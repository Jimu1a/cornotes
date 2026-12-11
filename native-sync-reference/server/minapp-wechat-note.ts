import { createHash } from 'node:crypto';
import { block, newTitle, parsePaste, validUrl, type Block, type Note } from '../miniprogram/core/model';
import { minappWechatMessage } from './minapp-wechat-event';

type JournalNote = {
  operation_id: string;
  entity_id: string;
  kind: 'note';
  action: 'put';
  body: string;
};

function trimmed(value: unknown, length: number): string {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

function coordinate(raw: unknown, limit: number): number | undefined {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(raw))) return;
  const number = Number(raw);
  if (Number.isFinite(number) && Math.abs(number) <= limit) return number;
}

export function minappWechatNote(
  event: unknown,
  config: { appId: string; triggerEventType: string; now?: number; attachmentId?: string },
): JournalNote | null {
  const message = minappWechatMessage(event, config.triggerEventType, config.appId);
  const msgId = message.MsgId;
  const sender = message.FromUserName;
  const created = message.CreateTime;
  const now = config.now ?? Date.now();
  if (typeof msgId !== 'string' || !/^\d{1,24}$/.test(msgId) ||
      typeof sender !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sender) ||
      (typeof created !== 'number' && typeof created !== 'string') ||
      !/^\d{1,11}$/.test(String(created))) return null;
  const createdAt = Number(created) * 1000;
  if (createdAt < 1 || createdAt > now + 60_000) return null;
  const key = createHash('sha256').update(JSON.stringify([config.appId, sender, msgId])).digest('hex');
  const id = 'oa-' + key;
  let title = '', original = '';
  let blocks: Block[];
  switch (message.MsgType) {
    case 'image':
    case 'video':
    case 'shortvideo': {
      if (config.attachmentId !== id + '-media') return null;
      const kind = message.MsgType === 'image' ? 'image' : 'video';
      title = kind === 'image' ? '公众号图片' : '公众号视频';
      blocks = [block(kind, { attachmentId: config.attachmentId, title })];
      break;
    }
    case 'text': {
      original = trimmed(message.Content, 48 * 1024);
      if (!original || /^绑定[ \t]+[A-Za-z0-9_-]{16}$/.test(original)) return null;
      const parsed = parsePaste(original);
      title = parsed.title;
      // Avoid any inferred image URL. Private media uses an authorized worker.
      blocks = parsed.blocks.map(b => b.kind === 'image' ? { ...b, kind: 'link', src: '', cover: '' } : b);
      break;
    }
    case 'link': {
      const url = trimmed(message.Url, 4096);
      if (!/^https?:\/\//i.test(url) || !validUrl(url)) return null;
      title = trimmed(message.Title, 160);
      original = url;
      blocks = [block('link', { url, title, caption: trimmed(message.Description, 2048) })];
      break;
    }
    case 'location': {
      const lat = coordinate(message.Location_X, 90);
      const lon = coordinate(message.Location_Y, 180);
      if (lat === undefined || lon === undefined) return null;
      title = trimmed(message.Label, 1024);
      original = [title, '位置：' + lat + ', ' + lon].filter(Boolean).join('\n');
      blocks = [block('text', { text: original })];
      break;
    }
    case 'voice': {
      original = trimmed(message.Recognition, 48 * 1024);
      if (!original) return null;
      blocks = [block('text', { text: original })];
      break;
    }
    default:
      return null;
  }
  if (!blocks.length) return null;
  const note: Note = {
    id, title: title || newTitle(original), originals: original ? [original] : [],
    blocks: blocks.map((item, index) => ({ ...item, id: (item.attachmentId ? id + '-block-' : 'oa-block-') + (index + 1) })),
    source: 'official', createdAt, updatedAt: createdAt,
  };
  return { operation_id: id, entity_id: id, kind: 'note', action: 'put', body: JSON.stringify(note) };
}
