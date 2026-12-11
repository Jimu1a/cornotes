import { detectMediaMime, wechatImageUrl } from './media-format';
import type { Attachment } from './types';

type CloudRequest = { get(url: string, options: {
  responseType: 'arraybuffer'; maxRedirects: number; timeout: number; maxContentLength: number;
  headers: Record<string, string>;
}): Promise<{ status: number; data: Uint8Array | ArrayBuffer }> };

// WeChat also delivers HTTP PicUrl values. Upgrade only an allowed WeChat CDN
// hostname before making a request. No token, redirect, or arbitrary host.
export const officialImageUrl = (raw: unknown) =>
  wechatImageUrl(typeof raw === 'string' ? raw.replace(/^http:\/\//i, 'https://') : raw);

export class OfficialImageUnavailable extends Error {}

export function minappWechatImage(request: CloudRequest) {
  return async (raw: unknown): Promise<Attachment> => {
    const url = officialImageUrl(raw);
    if (!url) throw new OfficialImageUnavailable('No supported WeChat CDN image URL');
    const limit = 6 * 1024 * 1024;
    let response: Awaited<ReturnType<CloudRequest['get']>>;
    try {
      response = await request.get(url, {
        responseType: 'arraybuffer', maxRedirects: 0, timeout: 8000, maxContentLength: limit,
        headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif', 'Accept-Encoding': 'identity' },
      });
    } catch (failure) {
      // Axios errors include the original request URL. Retain only the
      // numeric status or known retry code for the cloud task logs.
      const e = failure as { response?: { status?: number }; code?: string } | null;
      const status = e?.response?.status;
      if (typeof status === 'number' && [301, 302, 307, 308, 401, 403, 404, 410].includes(status)) {
        throw new OfficialImageUnavailable('WeChat CDN did not provide the image');
      }
      if (typeof status === 'number') throw Object.assign(new Error('WeChat CDN image request failed'), { status });
      const code = e?.code === 'ECONNABORTED' ? 'ETIMEDOUT' : e?.code;
      const sanitized = ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED'].includes(code ?? '') ? code : undefined;
      throw Object.assign(new Error('WeChat CDN image request failed'), { code: sanitized });
    }
    if (response.status !== 200 || (!(response.data instanceof Uint8Array) && !(response.data instanceof ArrayBuffer))) {
      throw new OfficialImageUnavailable('WeChat CDN did not return an image file');
    }
    const bytes = response.data instanceof Uint8Array ? response.data : new Uint8Array(response.data);
    const mime = bytes.byteLength <= limit && detectMediaMime(bytes, 'image');
    if (!mime) throw new OfficialImageUnavailable('WeChat CDN image size or type not supported');
    return { bytes, mime };
  };
}
