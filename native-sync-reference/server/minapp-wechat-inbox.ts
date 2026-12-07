import { createHash } from 'node:crypto';
import { minappWechatMessage } from './minapp-wechat-event';

type InboxRow = { message_key: string; msg_type: string; body: string };

export interface PrivateInbox {
  /** The backend must enforce a unique index on message_key. */
  insert(row: InboxRow): Promise<void>;
  find(key: string): Promise<InboxRow | null>;
}

export function minappWechatInbox(config: {
  triggerEventType: string;
  appId: string;
  inbox: PrivateInbox;
}) {
  return async (event: unknown): Promise<{ status: 'queued' | 'duplicate' | 'ignored' }> => {
    const message = minappWechatMessage(event, config.triggerEventType, config.appId);
    if (message.MsgType === 'event') return { status: 'ignored' };
    if (message.MsgType === 'text' && typeof message.Content === 'string' &&
        /^绑定[ \t]+[A-Za-z0-9_-]{16}$/.test(message.Content.trim())) {
      // The binding endpoint must handle the proof separately. Until wired,
      // fail explicitly without retaining the code or acknowledging a save.
      throw new Error('Binding command requires the private binding handler');
    }
    const sender = message.FromUserName;
    const id = message.MsgId;
    // WeChat message IDs can exceed the JS safe integer range.
    if (typeof sender !== 'string' || !sender || sender.length > 128 ||
        typeof id !== 'string' || !/^\d{1,24}$/.test(id)) {
      throw new Error('Invalid sender or message ID');
    }
    const message_key = createHash('sha256')
      .update(JSON.stringify([config.appId, sender, id]))
      .digest('hex');
    const body = JSON.stringify(message);
    if (Buffer.byteLength(body) > 64 * 1024) throw new Error('Inbox payload exceeds size limit');
    const msg_type = String(message.MsgType);

    try {
      await config.inbox.insert({ message_key, msg_type, body });
      return { status: 'queued' };
    } catch (writeError) {
      // A retry can follow either a unique-index collision or a committed
      // write whose acknowledgement was lost.
      const existing = await config.inbox.find(message_key).catch(() => null);
      if (existing?.message_key === message_key && existing.msg_type === msg_type) {
        return { status: 'duplicate' };
      }
      throw writeError;
    }
  };
}
