import { minappWechatBinding } from './minapp-wechat-binding';
import { minappBindingStore, type BindingCloudSdk } from './minapp-wechat-binding-store';
import { minappWechatJournal, type JournalCloudSdk } from './minapp-wechat-journal';
import { minappWechatNote } from './minapp-wechat-note';

type InboxRow = { id?: string; message_key?: string; msg_type?: string; body?: string };
type InboxCloudSdk = { TableObject: new (table: number) => { get(id: string): Promise<{ data: InboxRow }> } };
declare const BaaS: BindingCloudSdk & JournalCloudSdk & InboxCloudSdk;
type SyncConfig = { appId: string; identityPepper: string; inboxTable: number; journalTable: number };
type InboxTrigger = {
  eventType?: string;
  data?: InboxRow & { subject?: string; event?: string; schema_id?: number; after?: InboxRow };
};

const retryStatuses = new Set([408, 429, 500, 502, 503, 504]);
const retryNetworkErrors = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED']);
const pauseForRetry = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function retryable(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const failure = error as { status?: number; statusCode?: number; code?: number | string; response?: { status?: number } };
  const status = failure.status ?? failure.statusCode ?? failure.response?.status;
  if (status !== undefined) return retryStatuses.has(status);
  return typeof failure.code === 'number' ? retryStatuses.has(failure.code) :
    typeof failure.code === 'string' && retryNetworkErrors.has(failure.code);
}

export function createInboxSync(config: SyncConfig, sdk = BaaS, now = Date.now, pause = pauseForRetry) {
  const wxSource = { appId: config.appId, triggerEventType: 'wechat_message' };
  const binding = minappWechatBinding({
    ...wxSource, identityPepper: config.identityPepper, now,
    store: minappBindingStore(sdk, 'cornotes_wechat_bindings'),
  });
  const write = minappWechatJournal(sdk, config.journalTable);
  const inboxSdk: InboxCloudSdk = sdk;

  async function route(id: string) {
    // V1 only supplies a flat row and no schema ID. Always re-read by ID
    // from the configured private table rather than trusting event contents.
    const result = await new inboxSdk.TableObject(config.inboxTable).get(id);
    const row = result?.data;
    if (row?.id !== id || !row.message_key || typeof row.body !== 'string' ||
        Buffer.byteLength(row.body) > 256 * 1024) throw new Error('Invalid official inbox row');
    const body = JSON.parse(row.body) as Record<string, unknown> | null;
    if (!body || Array.isArray(body) || body.source !== 'wechat_official_account' ||
        body.app_id !== config.appId || typeof body.MsgType !== 'string' || body.MsgType !== row.msg_type) {
      throw new Error('Invalid official inbox message');
    }
    const message = {
      eventType: wxSource.triggerEventType,
      data: { subject: 'WeChatMessage', payload: { ...body, _AppId: config.appId } },
    };
    const entry = minappWechatNote(message, { ...wxSource, now: now() });
    if (!entry) return { status: 'pending_or_unsupported' };
    const owner = await binding.resolveOwner(message);
    if (!owner) return { status: 'awaiting_binding_or_history_confirmation' };
    return { status: await write(entry, owner) };
  }

  return async (event: InboxTrigger) => {
    const data = event?.data;
    if (event?.eventType !== 'flex_schema' || !data) throw new Error('Untrusted official inbox trigger');
    const version2 = data.subject !== undefined || data.after !== undefined;
    if (version2 && (data.subject !== 'FlexSchema' || data.event !== 'on_create' ||
        data.schema_id !== config.inboxTable)) throw new Error('Untrusted official inbox trigger');
    const id = version2 ? data.after?.id : data.id;
    if (typeof id !== 'string' || !/^[a-z0-9_-]{8,64}$/i.test(id)) throw new Error('Invalid official inbox row ID');

    const delays = [150, 450];
    for (const delay of delays) {
      try {
        return await route(id);
      } catch (error) {
        if (!retryable(error)) throw error;
        await pause(delay);
      }
    }
    return route(id);
  };
}

export async function main(_event: InboxTrigger) {
  throw new Error('Inbox sync requires private server configuration');
}
