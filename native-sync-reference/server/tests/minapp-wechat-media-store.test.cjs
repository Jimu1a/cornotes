const test = require('node:test');
const assert = require('node:assert/strict');
const { minappWechatMediaStore } = require('../../.ingest-dist/server/minapp-wechat-media-store.js');

const id = 'oa-' + 'd'.repeat(64) + '-media';
const owner = 42;
const bytes = Buffer.alloc(70_000, 12);
Buffer.from('ffd8ffe0', 'hex').copy(bytes);
const file = { bytes, mime: 'image/jpeg' };

function fixture() {
  const rows = new Map();
  let writeMode;
  let creates = 0;
  class Query {
    in(key, values) { assert.equal(key, 'part_key'); this.keys = values; }
  }
  class TableObject {
    constructor(name) { assert.equal(name, 'fixture-private-media'); }
    setQuery(query) { this.query = query; return this; }
    limit(limit) { this.max = limit; return this; }
    async find() {
      assert.equal(this.max, this.query.keys.length + 1);
      return { data: { objects: this.query.keys.map(key => rows.get(key)).filter(Boolean) } };
    }
    async createMany(batch, options) {
      creates++;
      assert.deepEqual(options, { enableTrigger: false });
      const toSave = writeMode === 'partial' ? batch.slice(0, 1) : batch;
      for (const row of toSave) {
        assert(!rows.has(row.part_key));
        rows.set(row.part_key, row);
      }
      if (writeMode === 'lost') throw new Error('response lost');
      return { data: { succeed: toSave.length } };
    }
  }
  return {
    store: minappWechatMediaStore({ Query, TableObject }, 'fixture-private-media'),
    rows,
    failAs: mode => { writeMode = mode; },
    writes: () => creates,
  };
}

test('private image parts and manifest are written once and only the owner can read them', async () => {
  const { store, rows, writes } = fixture();
  assert.equal(await store.put(id, owner, file), id);
  assert.equal(rows.size, 4);
  for (const row of rows.values()) {
    assert.equal(row.created_by, owner);
    assert.deepEqual(row.read_perm, ['user:' + owner]);
    assert.deepEqual(row.write_perm, []);
  }
  const count = writes();
  assert.equal(await store.put(id, owner, file), id);
  assert.equal(writes(), count);
  assert.deepEqual(await store.get(id, owner), file);
  await assert.rejects(store.get(id, owner + 1), /owner or permissions/);
  await assert.rejects(store.put(id, owner + 1, file), /owner or permissions/);
  rows.get(id + '-0').read_perm = ['user:*'];
  await assert.rejects(store.get(id, owner), /owner or permissions/);
});

test('a partial media write cannot publish a manifest and a retry recovers after a lost response', async () => {
  const { store, rows, failAs } = fixture();
  failAs('partial');
  await assert.rejects(store.put(id, owner, file), /write incomplete/);
  assert.equal(rows.has(id + '-manifest'), false);
  assert.equal(await store.get(id, owner), null);
  assert.equal(rows.size, 1);
  failAs('lost');
  assert.equal(await store.put(id, owner, file), id);
  assert.deepEqual(await store.get(id, owner), file);
  const part = rows.get(id + '-1');
  part.payload = 'A' + part.payload.slice(1);
  await assert.rejects(store.get(id, owner), /contents were not verified/);
});
