import { minappWechatInbox, type PrivateInbox } from './minapp-wechat-inbox';

type ObjectRecord = Record<string, unknown>;
type InboxRow = Parameters<PrivateInbox['insert']>[0];
type Query = { compare(field: 'message_key', operator: '=', value: string): void };
type Table = {
  create(): { set(row: InboxRow): void; save(): Promise<unknown> };
  setQuery(query: Query): Table;
  limit(max: number): Table;
  find(): Promise<unknown>;
};
type SDK = { TableObject: new (name: string) => Table; Query: new () => Query };
type Settings = { mode: 'disabled' | 'probe' | 'live'; triggerEventType: string; appId: string; privateAclVerified: boolean };

declare const BaaS: SDK;

const INBOX = 'cornotes_wechat_inbox';
const sourceFormat = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const configured = {
  mode: 'disabled',
  triggerEventType: '',
  appId: '',
  privateAclVerified: false,
} as Settings;

function object(value: unknown): ObjectRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as ObjectRecord : undefined;
}

export function minappInboxTable(sdk: SDK): PrivateInbox {
  return {
    async insert(row) {
      const item = new sdk.TableObject(INBOX).create();
      item.set(row);
      const saved = object(await item.save());
      const stored = object(saved?.data);
      // The SDK may return success for a partial write on a field type conflict.
      if ((saved?.statusCode ?? saved?.status) !== 201 ||
          stored?.message_key !== row.message_key ||
          stored?.msg_type !== row.msg_type || stored?.body !== row.body) {
        throw new Error('Inbox acknowledgement incomplete');
      }
    },
    async find(key) {
      const query = new sdk.Query();
      query.compare('message_key', '=', key);
      const table = new sdk.TableObject(INBOX).setQuery(query).limit(2);
      const data = object(object(await table.find())?.data);
      const rows = data?.objects;
      if (!Array.isArray(rows) || rows.length !== 1) return null;
      const row = object(rows[0]);
      if (row?.message_key !== key || typeof row.msg_type !== 'string' ||
          typeof row.body !== 'string') return null;
      return { message_key: key, msg_type: row.msg_type, body: row.body };
    },
  };
}

export function minappWechatRuntime(config: Settings, sdk?: SDK, info = console.info) {
  return async (event: unknown): Promise<unknown> => {
    if (config.mode === 'probe') {
      const envelope = object(event);
      const source = envelope?.eventType;
      const data = object(envelope?.data);
      // No request object, job identifier, payload fields, or raw message here.
      info('cornotes-wechat-envelope', {
        eventType: typeof source === 'string' && sourceFormat.test(source) ? source : 'missing-or-invalid',
        hasWeChatMessageSubject: data?.subject === 'WeChatMessage',
        hasObjectPayload: Boolean(object(data?.payload)),
      });
      return { status: 'probe_only' };
    }
    if (config.mode !== 'live' || !config.privateAclVerified || !sdk ||
        !sourceFormat.test(config.triggerEventType) || !/^wx[a-f0-9]{16}$/i.test(config.appId)) {
      throw new Error('WeChat inbox disabled or not configured');
    }
    // The deployable adapter is V2-only. The source enum may be reused by
    // other trigger kinds; the platform-provided subject distinguishes them.
    const data = object(object(event)?.data);
    if (data?.subject !== 'WeChatMessage' || !object(data.payload)) {
      throw new Error('Unsupported WeChat trigger envelope');
    }
    // A caller-supplied payload can never configure source, table, or ACL.
    return minappWechatInbox({
      appId: config.appId,
      triggerEventType: config.triggerEventType,
      inbox: minappInboxTable(sdk),
    })(event);
  };
}

type Callback = (err: Error | null, result?: unknown) => void;

export function makeMain(runtime: ReturnType<typeof minappWechatRuntime>) {
  return function main(event: unknown, callback: Callback): void {
    void runtime(event).then(
      result => callback(null, result),
      () => callback(new Error('WeChat inbox invocation failed')),
    );
  };
}

/** 知晓云入口：生成的单文件默认禁用，不会写表。 */
export function main(event: unknown, callback: Callback): void {
  makeMain(minappWechatRuntime(configured, typeof BaaS === 'undefined' ? undefined : BaaS))(event, callback);
}
