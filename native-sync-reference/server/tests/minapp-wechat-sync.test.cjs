const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac, createHash } = require('node:crypto');
const { createInboxSync } = require('../../.ingest-dist/server/minapp-wechat-sync-entry.js');
const { OfficialImageUnavailable } = require('../../.ingest-dist/server/minapp-wechat-image.js');

function fixture(media) {
  const appId = 'fixture-official';
  const identityPepper = 'fixture-only-not-a-production-secret';
  const sender = 'fixture-sender';
  const time = 1700000010000;
  const journal = [];
  const attachments = new Map();
  const retries = [];
  let durableRow;
  let readFailures = [];
  let failAfterCommit = false;
  let journalReadFailure;
  const binding = {
    account_id: 17,
    sender_key: createHmac('sha256', identityPepper)
      .update(JSON.stringify(['cornotes-wechat-binding-v1', appId, sender])).digest('hex'),
    binding_status: 'bound', verified_at: new Date(time - 5000).toISOString(),
    code_hash: 'a'.repeat(48), expires_at: 0, revision: 'b'.repeat(48),
    read_perm: [], write_perm: [],
  };
  class Query {
    filters = [];
    compare(field, operator, value) {
      assert.equal(operator, '=');
      this.filters.push([field, value]);
    }
    in(field, values) { assert.equal(field, 'part_key'); this.keys = values; }
  }
  class TableObject {
    constructor(name) { this.name = name; }
    async get(id) {
      assert.equal(this.name, 42);
      assert.equal(id, durableRow?.id);
      if (readFailures.length) throw readFailures.shift();
      return { data: durableRow };
    }
    limit() { return this; }
    setQuery(query) { this.query = query; return this; }
    async find() {
      if (this.name === 100) return { data: { objects: this.query.keys.map(key => attachments.get(key)).filter(Boolean) } };
      if (this.name === 99 && journalReadFailure) {
        const error = journalReadFailure;
        journalReadFailure = undefined;
        throw error;
      }
      const rows = this.name === 'cornotes_wechat_bindings' ? [binding] : journal;
      return { data: { objects: rows.filter(row => this.query.filters.every(([k, v]) => row[k] === v)) } };
    }
    async createMany(batch, options) {
      assert.equal(this.name, 100);
      assert.deepEqual(options, { enableTrigger: false });
      for (const row of batch) attachments.set(row.part_key, row);
      return { data: { succeed: batch.length } };
    }
    create() {
      assert.equal(this.name, 99);
      let fields;
      return {
        set(values) { fields = values; },
        async save() {
          journal.push(fields);
          if (failAfterCommit) {
            failAfterCommit = false;
            journalReadFailure = { code: 'ECONNRESET' };
            throw { status: 503 };
          }
        },
      };
    }
  }
  const receive = createInboxSync({ appId, identityPepper, inboxTable: 42, journalTable: 99, media },
    { Query, TableObject }, () => time, async delay => { retries.push(delay); });
  function event(fields = {}, inboxKeyFormat = 'digest') {
    const body = {
        source: 'wechat_official_account', app_id: appId, MsgType: 'text', MsgId: '1234567890123456789',
        FromUserName: sender, Content: '生产验收样例', CreateTime: String(time / 1000), ...fields,
    };
    const digest = createHash('sha256').update(JSON.stringify([appId, body.FromUserName, body.MsgId])).digest('hex');
    durableRow = {
      id: 'fixture-row', message_key: inboxKeyFormat === 'production' ? appId + ':' + body.MsgId :
        inboxKeyFormat === 'mismatch' ? appId + ':123' : digest,
      msg_type: body.MsgType, body: JSON.stringify(body),
    };
    return { eventType: 'flex_schema', data: {
      subject: 'FlexSchema', event: 'on_create', schema_id: 42, after: { id: durableRow.id },
    } };
  }
  return { event, receive, journal, attachments, retries, time, binding, setReadFailures: errors => { readFailures = errors; },
    loseNextWriteAcknowledgement: () => { failAfterCommit = true; } };
}

test('only committed inbox rows are journaled for the account bound when the message was sent', async () => {
  const { event, receive, journal, time } = fixture();
  await assert.rejects(receive({ ...event(), eventType: 'sdk' }), /Untrusted/);
  await assert.rejects(receive({ ...event(), data: { ...event().data, schema_id: 43 } }), /Untrusted/);
  await assert.rejects(receive(event({ app_id: 'another-official' })), /Invalid/);
  assert.deepEqual(await receive(event({ CreateTime: String(time / 1000 - 20) })), { status: 'awaiting_binding_or_history_confirmation' });
  assert.deepEqual(await receive(event({ FromUserName: 'somebody-else' })), { status: 'awaiting_binding_or_history_confirmation' });
  assert.deepEqual(await receive(event({ Content: '绑定 fixture_code_123' })), { status: 'pending_or_unsupported' });
  assert.equal(journal.length, 0);
  assert.deepEqual(await receive(event()), { status: 'saved' });
  assert.deepEqual(await receive({ eventType: 'flex_schema', data: {
    id: event().data.after.id, body: 'forged text must not be used',
  }}), { status: 'duplicate' });
  assert.equal(journal.length, 1);
  assert.equal(journal[0].created_by, 17);
  assert.deepEqual(journal[0].read_perm, ['user:17']);
  assert.deepEqual(journal[0].write_perm, ['user:17']);
  assert.equal(JSON.parse(journal[0].body).source, 'official');
});

test('a standard WeChat article share reaches the owner journal as a link card', async () => {
  const { event, receive, journal } = fixture();
  const Url = 'https://mp.weixin.qq.com/s/example';
  assert.deepEqual(await receive(event({ MsgType: 'link', Url, Title: '文章标题', Description: '文章摘要' })), { status: 'saved' });
  const [record] = journal;
  const note = JSON.parse(record.body);
  assert.equal(record.created_by, 17);
  assert.deepEqual(record.read_perm, ['user:17']);
  assert.deepEqual(note.originals, [Url]);
  assert.deepEqual(note.blocks.map(({ kind, url, title, caption }) => ({ kind, url, title, caption })), [
    { kind: 'link', url: Url, title: '文章标题', caption: '文章摘要' },
  ]);
});

test('raw media without a private attachment store stays pending instead of reporting a saved note', async () => {
  const { event, receive, journal } = fixture();
  for (const MsgType of ['image', 'video', 'shortvideo']) {
    assert.deepEqual(await receive(event({ MsgType, MediaId: 'fixture-media' })), { status: 'pending_or_unsupported' });
  }
  assert.equal(journal.length, 0);
});

test('the configured private media archive runs only for post-binding messages and reuses a complete attachment', async () => {
  let downloads = 0;
  const media = { table: 100, async download(input) {
    downloads++;
    assert.deepEqual(input, { kind: 'image', mediaId: 'fixture-media', imageUrl: 'https://mmbiz.qpic.cn/fixture' });
    return { bytes: Buffer.from('ffd8ffe0123456', 'hex'), mime: 'image/jpeg' };
  } };
  const { event, receive, attachments, journal, time } = fixture(media);
  const image = { MsgType: 'image', MediaId: 'fixture-media', PicUrl: 'https://mmbiz.qpic.cn/fixture' };
  assert.deepEqual(await receive(event({ ...image, CreateTime: String(time / 1000 - 20) })),
    { status: 'awaiting_binding_or_history_confirmation' });
  assert.equal(attachments.size, 0);
  assert.deepEqual(await receive(event(image)), { status: 'saved' });
  assert.deepEqual(await receive(event(image)), { status: 'duplicate' });
  assert.equal(downloads, 1);
  assert.equal(attachments.size, 2);
  assert.equal(journal.length, 1);
  const { id, originals, blocks } = JSON.parse(journal[0].body);
  assert.deepEqual(originals, []);
  assert.equal(blocks[0].attachmentId, id + '-media');
  assert.equal(blocks[0].kind, 'image');
  assert.equal(blocks[0].src, '');
  assert.doesNotMatch(journal[0].body, /mmbiz|fixture-media/);
  assert.deepEqual(journal[0].read_perm, ['user:17']);
  assert.deepEqual(attachments.get(blocks[0].attachmentId + '-manifest').write_perm, []);
});

test('unsupported image downloads never produce a record and unbinding during a download prevents filing', async () => {
  const image = { MsgType: 'image', MediaId: 'fixture-media', PicUrl: 'https://mmbiz.qpic.cn/fixture' };
  const unavailable = fixture({ table: 100, async download() { throw new OfficialImageUnavailable('not available'); } });
  assert.deepEqual(await unavailable.receive(unavailable.event(image)), { status: 'media_unavailable' });
  assert.equal(unavailable.journal.length, 0);
  assert.equal(unavailable.attachments.size, 0);
  const unbound = fixture({ table: 100, async download() {
    unbound.binding.binding_status = 'unbound';
    return { bytes: Buffer.from('ffd8ffe0123456', 'hex'), mime: 'image/jpeg' };
  } });
  assert.deepEqual(await unbound.receive(unbound.event(image)), { status: 'awaiting_binding_or_history_confirmation' });
  assert.equal(unbound.journal.length, 0);
  assert.equal(unbound.attachments.size, 0);
});

test('a production receiver key resolves to the same private attachment and journal ID as a digest key', async () => {
  let downloads = 0;
  const { event, receive, attachments, journal } = fixture({ table: 100, async download() {
    downloads++;
    return { bytes: Buffer.from('ffd8ffe0123456', 'hex'), mime: 'image/jpeg' };
  } });
  const image = { MsgType: 'image', MediaId: 'fixture-media', PicUrl: 'http://mmbiz.qpic.cn/fixture' };
  await assert.rejects(receive(event(image, 'mismatch')), /inbox key mismatch/);
  assert.equal(downloads, 0);
  assert.deepEqual(await receive(event(image, 'production')), { status: 'saved' });
  assert.deepEqual(await receive(event(image)), { status: 'duplicate' });
  const note = JSON.parse(journal[0].body);
  assert.match(note.id, /^oa-[a-f0-9]{64}$/);
  assert.equal(note.blocks[0].attachmentId, note.id + '-media');
  assert.equal(journal.length, 1);
  assert.equal(attachments.size, 2);
  assert.equal(downloads, 1);
});

test('the official inbox retries transient failures and deduplicates a committed write with a lost response', async () => {
  const { event, receive, journal, retries, setReadFailures, loseNextWriteAcknowledgement } = fixture();
  setReadFailures([{ code: 500 }]);
  loseNextWriteAcknowledgement();
  assert.deepEqual(await receive(event()), { status: 'duplicate' });
  assert.deepEqual(retries, [150, 450]);
  assert.equal(journal.length, 1);
  assert.deepEqual(journal[0].read_perm, ['user:17']);
});

test('the official inbox stops on a permanent failure and reports a transient outage after three attempts', async () => {
  const { event, receive, journal, retries, setReadFailures } = fixture();
  const invalid = new Error('invalid column');
  invalid.status = 400;
  setReadFailures([invalid]);
  await assert.rejects(receive(event()), error => error === invalid);
  assert.deepEqual(retries, []);

  const offline = new Error('service unavailable');
  offline.response = { status: 503 };
  setReadFailures([offline, offline, offline]);
  await assert.rejects(receive(event()), error => error === offline);
  assert.deepEqual(retries, [150, 450]);
  assert.equal(journal.length, 0);
});
