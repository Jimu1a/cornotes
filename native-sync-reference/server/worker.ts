import { block, classify, host, newTitle, parsePaste, validUrl } from '../miniprogram/core/model';
import type { Attachment, CloudBlock, IngestRepository, Lease, LinkMetadataSource, MediaKind, MediaPart, MediaSource, SavePayload } from './types';

const imageLimit = 5 * 1024 * 1024;
const videoLimit = 15 * 1024 * 1024;
const mediaLifetime = 72 * 60 * 60_000; // local policy; confirm the actual account's API window before deployment
const officialMediaUnavailable = 'media_adapter_unavailable';
export class IngestProblem extends Error {
  constructor(readonly code: string, readonly terminal = false) { super(code); }
}
async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve().then(() => run(ctrl.signal)), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { ctrl.abort(); reject(new IngestProblem('upstream_timeout')); }, ms);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
export function detectMediaMime(content: Uint8Array, kind: MediaKind) {
  const b = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  if (kind === 'video') return b.length >= 12 && b.subarray(4, 8).toString() === 'ftyp' ? 'video/mp4' : undefined;
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString())) return 'image/gif';
  if (b.length >= 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
}
const clean = (s?: string) => s?.replace(/[\x00-\x1F\x7F]+/g, ' ').trim().slice(0, 300) || '';
const captionEdges = /^[\s"'“”‘’「」『』《》〈〉]+|[\s"'“”‘’「」『』《》〈〉]+$/gu;
async function enrich(b: CloudBlock, source?: LinkMetadataSource): Promise<CloudBlock> {
  if (!source || b.kind !== 'link' || !b.url || !validUrl(b.url)) return b;
  try {
    const metadata = await within(1000, signal => source.read(b.url, signal));
    return { ...b, title: clean(metadata?.title) || b.title, caption: b.caption || clean(metadata?.description) };
  } catch { return b; }
}
const linkBlock = (url: string, title = '', caption = '') => {
  if (url.length > 4096 || !validUrl(url)) return block('text', { text: [title, caption, url].filter(Boolean).join('\n') });
  return block(classify(url) === 'video' ? 'video' : 'link', { url, title: title || host(url), caption });
};
async function prepare(lease: Lease, now: number, options: WorkerOptions): Promise<SavePayload> {
  const w = lease.work, attachments: MediaPart[] = [];
  let blocks: CloudBlock[] = [], originals: string[] = [], title = '';
  if (w.type === 'text') {
    originals = [w.text];
    blocks = parsePaste(w.text).blocks.map(b => {
      if (!b.url) return b;
      const caption = b.caption.replace(captionEdges, '');
      return { ...b, caption, title: newTitle(caption) || host(b.url), kind: b.kind === 'image' ? 'link' : b.kind, src: '', cover: '' };
    });
    // Pure text stays titleless. A link card can have its own editable title.
    title = '';
  } else if (w.type === 'link') {
    originals = [[w.title, w.description, w.url].filter(Boolean).join('\n')];
    blocks = [linkBlock(w.url, w.title, w.description)];
  } else if (w.type === 'image' || w.type === 'video') {
    if (now >= Math.min(lease.sentAt, lease.receivedAt) + mediaLifetime) throw new IngestProblem('media_expired', true);
    const source = options.media;
    if (!source) throw new IngestProblem(officialMediaUnavailable, true);
    const load = async (kind: MediaKind, mediaId: string, id: string): Promise<string> => {
      const maxBytes = kind === 'image' ? imageLimit : videoLimit;
      const r: Attachment = await within(9000, signal => source.download({ account: lease.account, kind, mediaId, maxBytes, signal }));
      if (!r.bytes.byteLength || r.bytes.byteLength > maxBytes) throw new IngestProblem('media_size_limit', true);
      if (detectMediaMime(r.bytes, kind) !== r.mime) throw new IngestProblem('media_format_rejected', true);
      attachments.push({ id, mime: r.mime, bytes: r.bytes });
      return id;
    };
    const attachmentId = await load(w.type, w.mediaId, lease.id + '-media');
    const coverAttachmentId = w.thumbId ? await load('image', w.thumbId, lease.id + '-cover').catch(() => undefined) : undefined;
    blocks = [{ ...block(w.type), attachmentId, ...(coverAttachmentId ? { coverAttachmentId } : {}) }];
  }
  if (!blocks.length) throw new IngestProblem('empty_record', true);
  // This adapter is opt-in. Never dispatch arbitrary pasted URLs by default.
  if (options.metadata) {
    const selected = blocks.slice(0, 3);
    blocks = [...await Promise.all(selected.map(b => enrich(b, options.metadata))), ...blocks.slice(3)];
  }
  const createdAt = lease.sentAt;
  return { note: { title, id: lease.id, originals, blocks, source: 'official', createdAt, updatedAt: now }, attachments };
}
export type WorkerOptions = { now?: () => number; media?: MediaSource; metadata?: LinkMetadataSource; maxAttempts?: number };
export function worker(repo: IngestRepository, options: WorkerOptions = {}) {
  const time = options.now || Date.now;
  const cap = Math.max(1, Math.min(8, options.maxAttempts ?? 5));
  return async () => {
    const started = time();
    const lease = await repo.claim(started, 25_000);
    if (!lease) return 'idle';
    try {
      if (lease.attempts > cap) throw new IngestProblem('attempts_exhausted', true);
      if (lease.work.type === 'binding') return await repo.completeBindingMessage(lease, time()) ? 'handled' : 'stale';
      const data = await prepare(lease, started, options);
      data.note.updatedAt = time();
      return await repo.save(lease, data, time()) ? 'saved' : 'stale';
    } catch (error) {
      const problem = error instanceof IngestProblem ? error : new IngestProblem('processing_error');
      const now = time();
      const terminal = problem.terminal || lease.attempts >= cap;
      const nextAt = now + Math.min(60_000, 1000 * (2 ** (lease.attempts - 1)));
      if (!await repo.retry(lease, { terminal, now, nextAt, code: problem.code })) return 'stale';
      return terminal ? 'failed' : 'scheduled';
    }
  };
}
