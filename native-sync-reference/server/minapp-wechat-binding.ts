import { createHash, createHmac, randomBytes } from 'node:crypto';
import { minappWechatMessage } from './minapp-wechat-event';

type BindingState = 'waiting_wechat' | 'awaiting_confirmation' | 'bound' | 'unbound';
type PublicState = BindingState | 'expired';

export type MinappBindingRow = {
  account_id: number;
  sender_key: string;
  binding_status: BindingState;
  verified_at: string | null;
  code_hash: string;
  expires_at: number;
  revision: string;
};

export interface MinappBindingStore {
  byAccount(id: number): Promise<MinappBindingRow | null>;
  byCodeHash(hash: string): Promise<MinappBindingRow | null>;
  bySenderKey(key: string): Promise<MinappBindingRow | null>;
  /** Must preserve the table's unique account, code hash and sender constraints. */
  insert(row: MinappBindingRow): Promise<boolean>;
  /** Must test the revision and apply the update in one server operation. */
  replace(expected: MinappBindingRow, next: MinappBindingRow): Promise<boolean>;
}

const makeCode = () => randomBytes(12).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const fresh = () => randomBytes(24).toString('hex');
const digest = (code: string) => createHash('sha256').update('cornotes-bind-v1:' + code).digest('hex');
const codePattern = /^[A-Za-z0-9_-]{16}$/;
const ttl = 5 * 60_000;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function sdkAccount(event: unknown): number {
  const request = object(event);
  const user = object(object(request?.request)?.user);
  const id = user?.id;
  if (request?.eventType !== 'sdk' || typeof id !== 'number' || !Number.isSafeInteger(id) ||
      id < 1 || user?.is_anonymous || user?._anonymous) throw new Error('Authenticated SDK session required');
  return id;
}

function publicState(row: MinappBindingRow | null, now: number): PublicState {
  if (!row) return 'unbound';
  const state = row.binding_status;
  if ((state === 'waiting_wechat' || state === 'awaiting_confirmation') && row.expires_at <= now) return 'expired';
  return state;
}

export async function minappWechatBindingStatus(event: unknown, store: MinappBindingStore, now = Date.now) {
  const accountId = sdkAccount(event);
  return { state: publicState(await store.byAccount(accountId), now()) };
}

export function minappWechatBinding(config: {
  appId: string;
  triggerEventType: string;
  identityPepper: string;
  store: MinappBindingStore;
  now?: () => number;
}) {
  if (!config.appId || Buffer.byteLength(config.identityPepper) < 32) throw new Error('Missing binding configuration');
  const { store } = config;
  const now = config.now ?? Date.now;
  const senderKey = (sender: string) => createHmac('sha256', config.identityPepper)
    .update(JSON.stringify(['cornotes-wechat-binding-v1', config.appId, sender])).digest('hex');

  function release(row: MinappBindingRow) {
    return store.replace(row, {
      ...row, sender_key: 'released-' + fresh(), binding_status: 'unbound',
      verified_at: null, code_hash: fresh(), expires_at: 0, revision: fresh(),
    });
  }

  async function handleSdk(event: unknown): Promise<{ state: PublicState; code?: string; expiresAt?: number }> {
    const accountId = sdkAccount(event);
    const input = object(object(event)?.data);
    if (!input || !['status', 'start', 'confirm', 'unbind'].includes(String(input.action))) {
      throw new Error('Invalid binding action');
    }
    const current = await store.byAccount(accountId);
    const at = now();
    const state = publicState(current, at);
    if (input.action === 'status') return { state };
    if (input.action === 'start') {
      if (state === 'bound') return { state };
      const code = makeCode();
      const next: MinappBindingRow = {
        account_id: accountId, sender_key: 'pending-' + fresh(), binding_status: 'waiting_wechat',
        verified_at: null, code_hash: digest(code), expires_at: at + ttl, revision: fresh(),
      };
      const changed = current ? await store.replace(current, next) : await store.insert(next);
      if (!changed) throw new Error('Binding state changed; try again');
      return { state: 'waiting_wechat', code, expiresAt: next.expires_at };
    }
    if (input.action === 'unbind') {
      if (!current || state === 'unbound') return { state: 'unbound' };
      if (!await release(current)) throw new Error('Binding state changed; try again');
      return { state: 'unbound' };
    }
    if (!current || state !== 'awaiting_confirmation') return { state };
    if (typeof input.code !== 'string' || !codePattern.test(input.code) || digest(input.code) !== current.code_hash) {
      throw new Error('Invalid binding confirmation');
    }
    const changed = await store.replace(current, {
      ...current, binding_status: 'bound', verified_at: new Date(at).toISOString(),
      code_hash: fresh(), expires_at: 0, revision: fresh(),
    });
    if (!changed) throw new Error('Binding state changed; try again');
    return { state: 'bound' };
  }

  async function claimFromWechat(event: unknown): Promise<'not_binding' | 'rejected' | 'claimed'> {
    const message = minappWechatMessage(event, config.triggerEventType, config.appId);
    if (message.MsgType !== 'text' || typeof message.Content !== 'string') return 'not_binding';
    const match = /^绑定[ \t]+([A-Za-z0-9_-]{16})$/.exec(message.Content.trim());
    if (!match) return 'not_binding';
    const sender = message.FromUserName;
    if (typeof sender !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sender)) return 'rejected';
    const key = senderKey(sender);
    const row = await store.byCodeHash(digest(match[1]));
    if (!row || row.expires_at <= now()) return 'rejected';
    if (row.binding_status === 'awaiting_confirmation') return row.sender_key === key ? 'claimed' : 'rejected';
    if (row.binding_status !== 'waiting_wechat') return 'rejected';
    const previousClaim = await store.bySenderKey(key);
    if (previousClaim && (previousClaim.binding_status !== 'awaiting_confirmation' ||
        previousClaim.expires_at > now() || !await release(previousClaim))) return 'rejected';
    const changed = await store.replace(row, {
      ...row, sender_key: key, binding_status: 'awaiting_confirmation', revision: fresh(),
    });
    return changed ? 'claimed' : 'rejected';
  }

  async function resolveOwner(event: unknown): Promise<number | null> {
    const message = minappWechatMessage(event, config.triggerEventType, config.appId);
    const sender = message.FromUserName;
    if (typeof sender !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sender)) return null;
    const row = await store.bySenderKey(senderKey(sender));
    if (row?.binding_status !== 'bound' || !row.verified_at) return null;
    const created = message.CreateTime;
    if ((typeof created !== 'string' && typeof created !== 'number') || !/^\d{1,11}$/.test(String(created))) return null;
    const sentAt = Number(created) * 1000;
    const verifiedAt = Date.parse(row.verified_at);
    // Messages created before confirmation require a separate historical import.
    // In particular, a late retry must not move records across a rebind.
    return sentAt > verifiedAt && sentAt <= now() + 60_000 ? row.account_id : null;
  }

  return { handleSdk, claimFromWechat, resolveOwner };
}
