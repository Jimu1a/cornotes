const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { sha256 } = require('../dist/core/sha256');
const { baasMedia } = require('../dist/core/baas-media');
const { replayNotebook } = require('../dist/core/baas-notebook');
const { block, empty } = require('../dist/core/model');

test('mini program SHA-256 matches Node at the padding, chunk and image boundaries', () => {
  for (const size of [0, 1, 55, 56, 63, 64, 119, 120, 32768, 32771, 600000]) {
    const bytes = randomBytes(size);
    assert.equal(sha256(bytes), createHash('sha256').update(bytes).digest('hex'));
  }
});

const id = 'oa-' + 'a'.repeat(64);
const owner = Object.freeze({ accountId: 7, scope: 'test:7' });
const other = Object.freeze({ accountId: 8, scope: 'test:8' });
function fixture() {
  let active = owner, writes = 0, reset = 0, requests = 0, duringRead;
  const files = new Map(), rows = new Map();
  const bytes = randomBytes(32771);
  const add = (suffix, payload) => rows.set(id + '-media-' + suffix, {
    part_key: id + '-media-' + suffix, payload, created_by: 7, read_perm: ['user:7'], write_perm: [],
  });
  add('manifest', JSON.stringify({ mime: 'image/jpeg', size: bytes.length, count: 2, sha256: sha256(bytes) }));
  add('0', bytes.subarray(0, 32768).toString('base64'));
  add('1', bytes.subarray(32768).toString('base64'));
  const media = baasMedia({ Query: class { in(field, values) { assert.equal(field, 'part_key'); this.keys = values; } },
    TableObject: class {
      constructor(table) { assert.equal(table, 80); }
      setQuery(q) { this.keys = q.keys; return this; }
      limit(n) { assert.equal(n, this.keys.length + 1); return this; }
      async find() { requests++; duringRead?.(); return { data: { objects: this.keys.map(k => rows.get(k)).filter(Boolean) } }; }
    } }, 80, { current: () => active, async run(session, task) {
      assert.equal(session, active);
      return task();
    } }, { reset() { reset++; files.clear(); }, write(key, ext, data) {
      writes++; const path = '/' + key + '.' + ext;
      files.set(path, Buffer.from(data));
      return path;
    }, remove(path) { files.delete(path); }, decode(raw) { return Uint8Array.from(Buffer.from(raw, 'base64')).buffer; } });
  return { media, rows, bytes, files, change: (value) => { active = value; }, onRead: cb => { duringRead = cb; },
    stats: () => ({ writes, requests, reset }), attachment: id + '-media' };
}

test('owner reads private file once and an account change cannot reuse the cached path', async () => {
  const f = fixture();
  const path = await f.media.open(owner, f.attachment, 'image');
  assert.deepEqual(f.files.get(path), f.bytes);
  assert.equal(f.media.peek(owner, f.attachment, 'image'), path);
  assert.equal(await f.media.open(owner, f.attachment, 'image'), path);
  assert.equal(f.stats().requests, 2);
  f.change(other);
  assert.equal(f.media.peek(owner, f.attachment, 'image'), undefined);
  await assert.rejects(f.media.open(other, f.attachment, 'image'), /权限/);
  assert.equal(f.files.size, 0);
  assert.equal(f.stats().writes, 1);
});

test('public ACL, missing chunks, altered bytes, wrong kind and a session change never create local files', async () => {
  const corrupted = fixture();
  corrupted.rows.get(corrupted.attachment + '-1').payload = 'AQID';
  await assert.rejects(corrupted.media.open(owner, corrupted.attachment, 'image'), /完整性/);
  const widened = fixture();
  widened.rows.get(widened.attachment + '-0').read_perm = ['user:*'];
  await assert.rejects(widened.media.open(owner, widened.attachment, 'image'), /权限/);
  const missing = fixture();
  missing.rows.delete(missing.attachment + '-1');
  await assert.rejects(missing.media.open(owner, missing.attachment, 'image'), /未完整/);
  const wrongKind = fixture();
  await assert.rejects(wrongKind.media.open(owner, wrongKind.attachment, 'video'), /清单无效/);
  const switched = fixture();
  switched.onRead(() => switched.change(other));
  await assert.rejects(switched.media.open(owner, switched.attachment, 'image'), /账号已切换/);
  assert.ok([corrupted, widened, missing, wrongKind, switched].every(f => f.stats().writes === 0));
});

test('journal renders official attachment references and preserves mixed blocks without portable device paths', () => {
  const note = { id, title: '图片和文字', originals: [], source: 'official', createdAt: 1, updatedAt: 1,
    blocks: [block('image', { attachmentId: id + '-media' }, 'a'), block('text', { text: '补充说明' }, 'b')] };
  const change = { operationId: id, entityId: id, kind: 'note', action: 'put', body: note };
  assert.deepEqual(replayNotebook(empty, [change], []).notes[0].blocks, note.blocks);
  const invalid = { ...note, blocks: [{ ...note.blocks[0], attachmentId: 'oa-' + 'b'.repeat(64) + '-media' }] };
  assert.throws(() => replayNotebook(empty, [{ ...change, body: invalid }], []), /云端记录格式不正确/);
});
