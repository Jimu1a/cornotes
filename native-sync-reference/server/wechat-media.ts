import type { Attachment, MediaSource } from './types';
import { detectMediaMime } from './media-format';
import { IngestProblem } from './worker';

const wechatApi = 'https://api.weixin.qq.com';
const mediaHosts = new Set([
  'api.weixin.qq.com', 'file.api.weixin.qq.com', 'mmbiz.qpic.cn', 'mmbiz.qlogo.cn',
  'wx.qlogo.cn', 'mpvideo.qpic.cn',
]);
const tokenErrors = new Set([40001, 40014, 42001]);
const permissionErrors = new Set([40013, 40125, 40164, 48001, 50001]);
const jsonLimit = 32 * 1024;

function wechatFailure(code: unknown): IngestProblem {
  if (typeof code === 'number' && permissionErrors.has(code)) return new IngestProblem('media_api_permission_unavailable', true);
  if (code === 40007) return new IngestProblem('media_id_invalid_or_expired', true);
  if (code === 45009 || code === 45011) return new IngestProblem('media_api_rate_limited');
  return new IngestProblem('media_upstream_error');
}

async function readBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new IngestProblem('media_upstream_empty');
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    if (Number(response.headers.get('content-length')) > maxBytes) throw new IngestProblem('media_size_limit', true);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new IngestProblem('media_size_limit', true);
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof IngestProblem) throw error;
    throw new IngestProblem('media_upstream_error');
  } finally {
    reader.releaseLock();
  }
  if (!length) throw new IngestProblem('media_upstream_empty');
  return Buffer.concat(chunks, length);
}

function parseJson(bytes: Buffer): Record<string, unknown> {
  try {
    if (bytes.length <= jsonLimit) {
      const data: unknown = JSON.parse(bytes.toString('utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
    }
  } catch { /* Upstream diagnostics and credential-bearing URLs are never logged. */ }
  throw new IngestProblem('media_upstream_response_invalid');
}

function mediaLocation(value: string) {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new IngestProblem('media_download_url_rejected', true); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !mediaHosts.has(url.hostname) || Array.from(url.searchParams.keys()).some(key =>
        ['access_token', 'secret', 'appsecret'].includes(key.toLowerCase()))) {
    throw new IngestProblem('media_download_url_rejected', true);
  }
  return url;
}

export function wechatTemporaryMediaSource(config: {
  appId: string;
  appSecret: string;
  fetch?: typeof fetch;
  now?: () => number;
}): MediaSource {
  if (!/^wx[a-f0-9]{16}$/i.test(config.appId) || !/^[a-f0-9]{32}$/i.test(config.appSecret)) {
    throw new Error('Invalid private WeChat media configuration');
  }
  const fetchRequest = config.fetch ?? fetch;
  const time = config.now ?? Date.now;
  let cachedToken: { value: string; validUntil: number } | undefined;

  async function request(url: URL, init: RequestInit) {
    let response: Response;
    try { response = await fetchRequest(url, { ...init, redirect: 'manual' }); }
    catch { throw new IngestProblem('media_upstream_error'); }
    if (response.ok || response.status >= 300 && response.status < 400) return response;
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) throw new IngestProblem('media_api_permission_unavailable', true);
    if (response.status === 429) throw new IngestProblem('media_api_rate_limited');
    throw new IngestProblem('media_upstream_error');
  }

  async function token(signal: AbortSignal) {
    if (cachedToken && cachedToken.validUntil > time()) return cachedToken.value;
    const response = await request(new URL('/cgi-bin/stable_token', wechatApi), {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credential', appid: config.appId, secret: config.appSecret, force_refresh: false }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new IngestProblem('media_upstream_response_invalid');
    }
    const { access_token: value, expires_in: expires, errcode } = parseJson(await readBytes(response, jsonLimit));
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,512}$/.test(value) || typeof expires !== 'number' ||
        !Number.isInteger(expires) || expires <= 0 || expires > 7200) throw wechatFailure(errcode);
    cachedToken = { value, validUntil: time() + Math.max(0, expires - 60) * 1000 };
    return value;
  }

  async function decode(response: Response, input: Parameters<MediaSource['download']>[0], mayFollow: boolean): Promise<Attachment | number> {
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location || !mayFollow) throw new IngestProblem('media_download_url_rejected', true);
      return decode(await request(mediaLocation(location), { signal: input.signal }), input, false);
    }
    const bytes = await readBytes(response, mime === 'application/json' || mime === 'text/plain' ?
      Math.min(input.maxBytes, jsonLimit) : input.maxBytes);
    const detected = detectMediaMime(bytes, input.kind);
    if (detected && (!mime || mime === 'application/octet-stream' || detected === mime)) return { bytes, mime: detected };
    if (mime === 'application/json' || bytes.length <= jsonLimit && bytes.toString('utf8', 0, 64).trimStart().startsWith('{')) {
      const data = parseJson(bytes);
      if (typeof data.errcode === 'number' && data.errcode !== 0) return data.errcode;
      if (mayFollow && input.kind === 'video' && typeof data.video_url === 'string') {
        return decode(await request(mediaLocation(data.video_url), { signal: input.signal }), input, false);
      }
    }
    throw new IngestProblem('media_format_rejected', true);
  }

  async function download(input: Parameters<MediaSource['download']>[0], credential: string) {
    const url = new URL('/cgi-bin/media/get', wechatApi);
    url.searchParams.set('access_token', credential);
    url.searchParams.set('media_id', input.mediaId);
    return decode(await request(url, { signal: input.signal }), input, true);
  }

  return { async download(input) {
    if (input.account !== config.appId || !/^[A-Za-z0-9_=-]{1,1024}$/.test(input.mediaId) ||
        !Number.isSafeInteger(input.maxBytes) || input.maxBytes < 1 || input.maxBytes > 15 * 1024 * 1024) {
      throw new IngestProblem('media_request_rejected', true);
    }
    let credential = await token(input.signal);
    let result = await download(input, credential);
    if (typeof result === 'number' && tokenErrors.has(result)) {
      if (cachedToken?.value === credential) cachedToken = undefined;
      credential = await token(input.signal);
      result = await download(input, credential);
    }
    if (typeof result === 'number') throw wechatFailure(result);
    return result;
  } };
}
