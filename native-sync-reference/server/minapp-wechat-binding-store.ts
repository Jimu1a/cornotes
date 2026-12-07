import type { MinappBindingRow, MinappBindingStore } from './minapp-wechat-binding';

type Keys = Pick<MinappBindingRow, 'account_id' | 'code_hash' | 'sender_key' | 'revision'>;
type Query = { compare(field: keyof Keys, op: '=', value: string | number): void };
type Writable = {
  set(fields: Partial<MinappBindingRow>): void;
  set(field: 'read_perm' | 'write_perm', value: []): void;
  unset(field: 'verified_at'): void;
};
type Table = {
  setQuery(query: Query): Table;
  limit(count: number): Table;
  find(): Promise<{ data: { objects: unknown[] } }>;
  create(): Writable & { save(): Promise<unknown> };
  getWithoutData(query: Query): Writable & { update(options: { enableTrigger: false }): Promise<{ data: { succeed?: number } }> };
};
export type BindingCloudSdk = { Query: new () => Query; TableObject: new (table: string | number) => Table };

function checkedRow(value: unknown): MinappBindingRow {
  const row = value as Partial<MinappBindingRow> | null;
  if (!row || typeof row.account_id !== 'number' || !Number.isSafeInteger(row.account_id) || row.account_id < 1 ||
      typeof row.sender_key !== 'string' || !/^(?:pending-[a-f0-9]{48}|released-[a-f0-9]{48}|[a-f0-9]{64})$/.test(row.sender_key) ||
      typeof row.code_hash !== 'string' || !/^[a-f0-9]{48,64}$/.test(row.code_hash) ||
      typeof row.revision !== 'string' || !/^[a-f0-9]{48}$/.test(row.revision) ||
      typeof row.expires_at !== 'number' || !Number.isSafeInteger(row.expires_at) || row.expires_at < 0 ||
      !['waiting_wechat', 'awaiting_confirmation', 'bound', 'unbound'].includes(row.binding_status || '') ||
      (row.verified_at != null && (typeof row.verified_at !== 'string' || !Number.isFinite(Date.parse(row.verified_at)))) ||
      (row.binding_status === 'bound' && (!row.verified_at || !/^[a-f0-9]{64}$/.test(row.sender_key)))) {
    throw new Error('Invalid binding table record');
  }
  return {
    account_id: row.account_id, sender_key: row.sender_key, code_hash: row.code_hash,
    revision: row.revision, expires_at: row.expires_at, binding_status: row.binding_status!,
    verified_at: row.verified_at ?? null,
  };
}

/**
 * Requires a server SDK with a revision-conditional update. Validate on the
 * configured runtime before enabling the binding endpoints.
 */
export function minappBindingStore(sdk: BindingCloudSdk, table: string | number): MinappBindingStore {
  function query(filters: Partial<Keys>) {
    const q = new sdk.Query();
    for (const [field, value] of Object.entries(filters)) q.compare(field as keyof Keys, '=', value);
    return q;
  }

  async function find<K extends keyof Keys>(field: K, value: Keys[K]) {
    const result = await new sdk.TableObject(table).setQuery(query({ [field]: value })).limit(2).find();
    const rows = result?.data?.objects;
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Binding table uniqueness could not be verified');
    if (!rows.length) return null;
    const permissions = rows[0] as { read_perm?: unknown; write_perm?: unknown } | null;
    if (!Array.isArray(permissions?.read_perm) || permissions.read_perm.length ||
        !Array.isArray(permissions.write_perm) || permissions.write_perm.length) {
      throw new Error('Binding row must have no client read or write permission');
    }
    const row = checkedRow(rows[0]);
    if (row[field] !== value) throw new Error('Binding lookup did not match');
    return row;
  }

  return {
    byAccount: id => find('account_id', id),
    byCodeHash: hash => find('code_hash', hash),
    bySenderKey: key => find('sender_key', key),
    async insert(row) {
      const record = new sdk.TableObject(table).create();
      const { verified_at, ...data } = checkedRow(row);
      record.set(verified_at ? { ...data, verified_at } : data);
      record.set('read_perm', []);
      record.set('write_perm', []);
      try {
        await record.save();
      } catch (error) {
        const accepted = await find('account_id', row.account_id).catch(() => null);
        if (accepted) return accepted.revision === row.revision;
        throw error;
      }
      const accepted = await find('account_id', row.account_id);
      if (accepted?.revision !== row.revision) throw new Error('Private binding insert was not verified');
      return true;
    },
    async replace(expected, next) {
      if (expected.account_id !== next.account_id || expected.revision === next.revision) {
        throw new Error('Invalid binding revision');
      }
      const q = query({ account_id: expected.account_id, revision: expected.revision });
      const patch = new sdk.TableObject(table).limit(1).getWithoutData(q);
      const { verified_at, account_id: _accountId, ...changes } = checkedRow(next);
      patch.set(verified_at ? { ...changes, verified_at } : changes);
      if (!verified_at && expected.verified_at) patch.unset('verified_at');
      const result = await patch.update({ enableTrigger: false });
      if (result?.data?.succeed === 0) return false;
      if (result?.data?.succeed !== 1) throw new Error('Binding revision update was not acknowledged');
      const updated = await find('account_id', expected.account_id);
      return updated?.revision === next.revision;
    },
  };
}
