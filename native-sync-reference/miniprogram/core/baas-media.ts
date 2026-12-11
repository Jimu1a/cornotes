import type { BaasTables } from './baas-table';
import type { BaasSession, BaasSessionManager } from './baas-session';
import { officialAttachmentId } from './model';
import { sha256 } from './sha256';

const partSize = 32 * 1024;
const maxSize = 15 * 1024 * 1024;
const extensions = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/gif', 'gif'], ['image/webp', 'webp'], ['video/mp4', 'mp4'],
]);

type Cache = {
  reset(): void;
  write(id: string, extension: string, bytes: ArrayBuffer): string;
  remove(path: string): void;
  decode(input: string): ArrayBuffer;
};

export function miniFileCache(): Cache {
  const fs = wx.getFileSystemManager();
  const folder = wx.env.USER_DATA_PATH + '/cornotes-official-media-preview';
  return {
    reset() { try { fs.rmdirSync(folder, true); } catch { /* missing preview folder */ } },
    write(id, extension, bytes) {
      try { fs.mkdirSync(folder, true); } catch { /* the folder may already exist */ }
      const path = folder + '/' + id + '.' + extension;
      fs.writeFileSync(path, bytes, 'binary');
      return path;
    },
    remove(path) { try { fs.unlinkSync(path); } catch { /* removed on session reset */ } },
    decode: input => wx.base64ToArrayBuffer(input),
  };
}

export function baasMedia(sdk: BaasTables, table: number, manager: Pick<BaasSessionManager, 'current' | 'run'>, cache: Cache) {
  let active: BaasSession | null = null;
  let generation = 0;
  const files = new Map<string, { path: string; size: number }>();
  const pending = new Map<string, Promise<string>>();
  function clear() {
    active = null;
    generation++;
    pending.clear();
    files.clear();
    cache.reset();
  }
  clear(); // A restart never reuses files left by the previous session.

  async function fetchParts(keys: string[], owner: number) {
    const query = new sdk.Query();
    if (!query.in) throw new Error('暂时无法访问私有附件');
    query.in('part_key', keys);
    const response = await new sdk.TableObject(table).setQuery(query).limit(keys.length + 1).find();
    const rows = response?.data?.objects;
    const result = new Map<string, string>();
    if (!Array.isArray(rows) || rows.length !== keys.length) throw new Error('私有附件暂不可读或未完整归档');
    for (const row of rows) {
      if (!row?.part_key || !keys.includes(row.part_key) || result.has(row.part_key) || typeof row.payload !== 'string' ||
          (row.created_by !== owner && row.created_by !== String(owner)) ||
          !Array.isArray(row.read_perm) || row.read_perm.length !== 1 ||
          !['user:' + owner, 'user:{created_by}'].includes(row.read_perm[0]) ||
          !Array.isArray(row.write_perm) || row.write_perm.length) throw new Error('无法确认附件权限');
      result.set(row.part_key, row.payload);
    }
    return result;
  }

  async function fetchFile(id: string, owner: number, kind: 'image' | 'video', check: () => void) {
    const key = id + '-manifest';
    const content = (await fetchParts([key], owner)).get(key)!;
    check();
    if (content.length > 256) throw new Error('附件清单无效');
    const manifest = JSON.parse(content) as { mime: string; size: number; count: number; sha256: string };
    const ext = extensions.get(manifest?.mime);
    if (!ext || !manifest.mime.startsWith(kind + '/') ||
        !Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > maxSize ||
        manifest.count !== Math.ceil(manifest.size / partSize) ||
        typeof manifest.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.sha256)) throw new Error('附件清单无效');
    const bytes = new Uint8Array(manifest.size);
    for (let start = 0; start < manifest.count; start += 8) {
      const keys = Array.from({ length: Math.min(8, manifest.count - start) }, (_, i) => id + '-' + (start + i));
      const rows = await fetchParts(keys, owner);
      check();
      for (const [i, key] of keys.entries()) {
        const offset = (start + i) * partSize;
        const length = Math.min(partSize, manifest.size - offset);
        const part = rows.get(key)!;
        if (part.length !== Math.ceil(length / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(part)) throw new Error('附件分片无效');
        const decoded = new Uint8Array(cache.decode(part));
        if (decoded.byteLength !== length) throw new Error('附件分片无效');
        bytes.set(decoded, offset);
      }
    }
    if (sha256(bytes) !== manifest.sha256) throw new Error('附件完整性校验失败');
    return { bytes, ext };
  }

  return {
    clear,
    peek(session: BaasSession, id: string, kind: 'image' | 'video') {
      return manager.current() === session && active === session ? files.get(id + kind)?.path : undefined;
    },
    open(session: BaasSession, id: string, kind: 'image' | 'video'): Promise<string> {
      if (manager.current() !== session || !officialAttachmentId.test(id)) return Promise.reject(new Error('附件账号已切换'));
      if (active !== session) { clear(); active = session; }
      const key = id + kind, previous = files.get(key);
      if (previous) { files.delete(key); files.set(key, previous); return Promise.resolve(previous.path); }
      const running = pending.get(key);
      if (running) return running;
      const expected = generation;
      const check = () => {
        if (generation !== expected || manager.current() !== session) throw new Error('附件账号已切换');
      };
      const result = manager.run(session, async () => {
        check();
        return fetchFile(id, session.accountId, kind, check);
      }).then(({ bytes, ext }) => {
        check();
        let total = Array.from(files.values()).reduce((size, file) => size + file.size, bytes.byteLength);
        while (files.size >= 24 || total > 48 * 1024 * 1024) {
          const first = files.entries().next().value;
          if (!first) break;
          const [oldKey, file] = first;
          files.delete(oldKey);
          total -= file.size;
          cache.remove(file.path);
        }
        const path = cache.write(id, ext, bytes.buffer as ArrayBuffer);
        files.set(key, { path, size: bytes.byteLength });
        return path;
      }).finally(() => { if (pending.get(key) === result) pending.delete(key); });
      pending.set(key, result);
      return result;
    },
  };
}
