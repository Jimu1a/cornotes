import { createHash } from 'node:crypto';
import type { Attachment } from './types';
import { detectMediaMime } from './media-format';

const partSize = 32 * 1024;
const maxSize = 15 * 1024 * 1024;
const batchSize = 8;
const supportedMime = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4']);
const attachmentKey = /^oa-[a-f0-9]{64}-(media|cover)$/;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const partKey = (id: string, index: number) => id + '-' + index;
const manifestKey = (id: string) => id + '-manifest';

type Part = { part_key: string; payload: string };
type Row = Part & { created_by: number; read_perm: string[]; write_perm: string[] };
type Query = { in(field: 'part_key', keys: string[]): void };
type Table = {
  setQuery(query: Query): Table;
  limit(count: number): Table;
  find(): Promise<{ data: { objects: Row[] } }>;
  createMany(rows: Row[], options: { enableTrigger: false }): Promise<unknown>;
};
export type PrivateMediaCloudSdk = { Query: new () => Query; TableObject: new (table: string | number) => Table };

function authorize(id: string, owner: number) {
  if (!attachmentKey.test(id) || !Number.isSafeInteger(owner) || owner < 1) {
    throw new Error('Private attachment requires a verified account and stable ID');
  }
}

/** Use a unique part_key index and prohibit client creates on this table. */
export function minappWechatMediaStore(sdk: PrivateMediaCloudSdk, table: string | number) {
  async function find(keys: string[], owner: number) {
    const query = new sdk.Query();
    query.in('part_key', keys);
    const response = await new sdk.TableObject(table).setQuery(query).limit(keys.length + 1).find();
    const objects = response?.data?.objects;
    if (!Array.isArray(objects)) throw new Error('Private attachment query failed');
    const parts = new Map<string, string>();
    for (const row of objects) {
      if (!keys.includes(row.part_key) || parts.has(row.part_key) || typeof row.payload !== 'string' ||
          row.created_by !== owner || !Array.isArray(row.read_perm) || row.read_perm.length !== 1 ||
          !['user:' + owner, 'user:{created_by}'].includes(row.read_perm[0]) ||
          !Array.isArray(row.write_perm) || row.write_perm.length) {
        throw new Error('Private attachment owner or permissions could not be verified');
      }
      parts.set(row.part_key, row.payload);
    }
    return parts;
  }

  function missing(expected: Part[], stored: Map<string, string>) {
    return expected.filter(part => {
      const current = stored.get(part.part_key);
      if (current === undefined) return true;
      if (current !== part.payload) throw new Error('Private attachment contents conflict with a previous write');
      return false;
    });
  }

  async function ensure(expected: Part[], owner: number) {
    const keys = expected.map(part => part.part_key);
    const pending = missing(expected, await find(keys, owner));
    if (!pending.length) return;
    const rows = pending.map(part => ({ ...part, created_by: owner, read_perm: ['user:' + owner], write_perm: [] }));
    // Both a partial success and a lost acknowledgment must be resolved from
    // durable records before exposing a manifest or writing the owning note.
    let writeError: unknown;
    try { await new sdk.TableObject(table).createMany(rows, { enableTrigger: false }); }
    catch (error) { writeError = error; }
    if (missing(expected, await find(keys, owner)).length) {
      throw writeError ?? new Error('Private attachment write incomplete');
    }
  }

  return {
    async put(id: string, owner: number, file: Attachment) {
      authorize(id, owner);
      const { mime, bytes } = file;
      if (!supportedMime.has(mime) || bytes.byteLength < 1 || bytes.byteLength > maxSize ||
          detectMediaMime(bytes, mime.startsWith('video/') ? 'video' : 'image') !== mime) {
        throw new Error('Invalid private attachment format or size');
      }
      const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const count = Math.ceil(body.length / partSize);
      const manifest: Part = {
        part_key: manifestKey(id), payload: JSON.stringify({ mime, size: body.length, count, sha256: sha256(body) }),
      };
      // Check any previously committed manifest before touching its chunks.
      missing([manifest], await find([manifest.part_key], owner));
      for (let first = 0; first < count; first += batchSize) {
        const parts = Array.from({ length: Math.min(batchSize, count - first) }, (_, offset) => {
          const index = first + offset;
          return { part_key: partKey(id, index), payload: body.subarray(index * partSize, (index + 1) * partSize).toString('base64') };
        });
        await ensure(parts, owner);
      }
      await ensure([manifest], owner);
      return id;
    },
    async get(id: string, owner: number): Promise<Attachment | null> {
      authorize(id, owner);
      const key = manifestKey(id);
      const payload = (await find([key], owner)).get(key);
      if (payload === undefined) return null;
      if (payload.length > 256) throw new Error('Invalid private attachment manifest');
      const { mime, size, count, sha256: digest } = JSON.parse(payload) as {
        mime: string; size: number; count: number; sha256: string;
      };
      if (!supportedMime.has(mime) || !Number.isSafeInteger(size) || size < 1 || size > maxSize ||
          count !== Math.ceil(size / partSize) || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid private attachment manifest');
      const bytes = Buffer.alloc(size);
      for (let first = 0; first < count; first += batchSize) {
        const keys = Array.from({ length: Math.min(batchSize, count - first) }, (_, offset) => partKey(id, first + offset));
        const parts = await find(keys, owner);
        for (const [offset, part] of keys.entries()) {
          const content = parts.get(part);
          const start = (first + offset) * partSize;
          const length = Math.min(partSize, size - start);
          if (!content || content.length !== Math.ceil(length / 3) * 4) throw new Error('Private attachment part missing or invalid');
          const decoded = Buffer.from(content, 'base64');
          if (decoded.length !== length || decoded.toString('base64') !== content) throw new Error('Invalid private attachment part');
          decoded.copy(bytes, start);
        }
      }
      if (sha256(bytes) !== digest) throw new Error('Private attachment contents were not verified');
      return { bytes, mime };
    },
  };
}
