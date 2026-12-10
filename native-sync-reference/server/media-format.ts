import type { MediaKind } from './types';

const wechatImageHosts = new Set(['mmbiz.qpic.cn', 'mmbiz.qlogo.cn', 'wx.qlogo.cn']);

export function wechatImageUrl(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 4096) return;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash &&
        wechatImageHosts.has(url.hostname)) return url.href;
  } catch { /* URLs in WeChat payloads still require validation. */ }
}

export function detectMediaMime(content: Uint8Array, kind: MediaKind) {
  const b = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  if (kind === 'video') return b.length >= 12 && b.subarray(4, 8).toString() === 'ftyp' ? 'video/mp4' : undefined;
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString())) return 'image/gif';
  if (b.length >= 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
}
