import { minappWechatBinding } from './minapp-wechat-binding';
import { minappBindingStore, type BindingCloudSdk } from './minapp-wechat-binding-store';
import { minappWechatJournal, type JournalCloudSdk } from './minapp-wechat-journal';
import { minappWechatMediaStore, type PrivateMediaCloudSdk } from './minapp-wechat-media-store';
import { minappWechatNote } from './minapp-wechat-note';
import { minappWechatImage, officialImageUrl, OfficialImageUnavailable } from './minapp-wechat-image';
import { createHash } from 'node:crypto';
import type { Attachment, MediaKind } from './types';

type InboxRow = { id?: string; message_key?: string; msg_type?: string; body?: string };
type InboxCloudSdk = { TableObject: new (table: number) => { get(id: string): Promise<{ data: InboxRow }> } };
declare const BaaS: BindingCloudSdk & JournalCloudSdk & InboxCloudSdk & PrivateMediaCloudSdk &
  { request: Parameters<typeof minappWechatImage>[0] };
type SyncConfig = {
  appId: string; identityPepper: string; inboxTable: number; journalTable: number;
  media?: {
    table: string | number;
    // Transport is configured only when the official account can download media.
    download(input: { kind: MediaKind; mediaId: string; imageUrl?: string }): Promise<Attachment>;
  };
};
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
  const media = config.media && { download: config.media.download, store: minappWechatMediaStore(sdk, config.media.table) };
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
    const mediaKind = body.MsgType === 'image' ? 'image' :
      body.MsgType === 'video' || body.MsgType === 'shortvideo' ? 'video' : undefined;
    if (!entry && (!media || !mediaKind)) return { status: 'pending_or_unsupported' };
    const owner = await binding.resolveOwner(message);
    if (!owner) return { status: 'awaiting_binding_or_history_confirmation' };
    if (entry) return { status: await write(entry, owner) };

    if (!media || !mediaKind ||
        typeof body.FromUserName !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.FromUserName) ||
        typeof body.MsgId !== 'string' || !/^\d{1,24}$/.test(body.MsgId) ||
        typeof body.MediaId !== 'string' || !/^[A-Za-z0-9_=-]{1,1024}$/.test(body.MediaId)) {
      return { status: 'pending_or_unsupported' };
    }
    const expectedKey = createHash('sha256').update(JSON.stringify([config.appId, body.FromUserName, body.MsgId])).digest('hex');
    // The existing production receiver uses appId:MsgId. Verify that exact
    // format against the committed private row and keep the attachment and
    // note IDs independent of how the receiver stores its deduplication key.
    const legacyKey = config.appId + ':' + body.MsgId;
    if (row.message_key !== expectedKey && row.message_key !== legacyKey) {
      throw new Error('Official attachment inbox key mismatch');
    }
    const mediaId = `oa-${expectedKey}-media`;
    const mediaEntry = minappWechatNote(message, { ...wxSource, now: now(), attachmentId: mediaId });
    if (!mediaEntry) return { status: 'pending_or_unsupported' };
    const stored = await media.store.get(mediaId, owner);
    if (!stored) {
      const input: { kind: MediaKind; mediaId: string; imageUrl?: string } = { kind: mediaKind, mediaId: body.MediaId };
      if (mediaKind === 'image') input.imageUrl = officialImageUrl(body.PicUrl);
      let file: Attachment;
      try { file = await media.download(input); }
      catch (error) {
        if (error instanceof OfficialImageUnavailable) return { status: 'media_unavailable' };
        throw error;
      }
      if (!file.mime.startsWith(mediaKind + '/')) throw new Error('Private attachment category does not match the WeChat message');
      if (await binding.resolveOwner(message) !== owner) return { status: 'awaiting_binding_or_history_confirmation' };
      await media.store.put(mediaId, owner, file);
    }
    if (await binding.resolveOwner(message) !== owner) return { status: 'awaiting_binding_or_history_confirmation' };
    return { status: await write(mediaEntry, owner) };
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

export function createImageInboxSync(config: Omit<SyncConfig, 'media'> & { mediaTable: number }, sdk = BaaS) {
  const image = minappWechatImage(sdk.request);
  return createInboxSync({ ...config, media: { table: config.mediaTable, download(input) {
    if (input.kind !== 'image') throw new OfficialImageUnavailable('Only WeChat CDN images are configured');
    return image(input.imageUrl);
  } } }, sdk);
}

export async function main(_event: InboxTrigger) {
  throw new Error('Inbox sync requires private server configuration');
}
