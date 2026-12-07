import type { minappWechatNote } from './minapp-wechat-note';

type JournalEntry = NonNullable<ReturnType<typeof minappWechatNote>>;
type Row = JournalEntry & { created_by: number; read_perm: string[]; write_perm: string[] };
type Query = { compare(field: 'operation_id', operator: '=', value: string): void };
type Table = {
  setQuery(query: Query): Table;
  limit(count: number): Table;
  find(): Promise<{ data: { objects: Row[] } }>;
  create(): {
    set(row: Row): void;
    save(): Promise<unknown>;
  };
};
export type JournalCloudSdk = { Query: new () => Query; TableObject: new (table: string | number) => Table };

export function minappWechatJournal(sdk: JournalCloudSdk, table: string | number) {
  function verify(row: Row, entry: JournalEntry, owner: number) {
    const ownerOnly = (permissions: unknown) => Array.isArray(permissions) &&
      permissions.length === 1 && (permissions[0] === 'user:' + owner || permissions[0] === 'user:{created_by}');
    if (row.operation_id !== entry.operation_id || row.entity_id !== entry.entity_id ||
        row.kind !== entry.kind || row.action !== entry.action || row.body !== entry.body ||
        row.created_by !== owner || !ownerOnly(row.read_perm) || !ownerOnly(row.write_perm)) {
      throw new Error('Official sync record did not match the confirmed account');
    }
  }

  return async (entry: JournalEntry, owner: number): Promise<'saved' | 'duplicate'> => {
    if (!Number.isSafeInteger(owner) || owner < 1 ||
        !/^oa-[a-f0-9]{64}$/.test(entry.operation_id) || entry.operation_id !== entry.entity_id) {
      throw new Error('Cannot write an official sync record without a confirmed account');
    }
    const lookup = async () => {
      const query = new sdk.Query();
      query.compare('operation_id', '=', entry.operation_id);
      const result = await new sdk.TableObject(table).setQuery(query).limit(2).find();
      const rows = result?.data?.objects;
      if (!Array.isArray(rows) || rows.length > 1) throw new Error('Official sync record uniqueness was not verified');
      if (!rows.length) return false;
      verify(rows[0], entry, owner);
      return true;
    };
    if (await lookup()) return 'duplicate';
    const record = new sdk.TableObject(table).create();
    record.set({ ...entry, created_by: owner, read_perm: ['user:' + owner], write_perm: ['user:' + owner] });
    try {
      await record.save();
    } catch (error) {
      if (await lookup()) return 'duplicate';
      throw error;
    }
    if (!await lookup()) throw new Error('Official sync record was not verified after saving');
    return 'saved';
  };
}
