const test = require('node:test');
const assert = require('node:assert/strict');
const { minappWechatMessage } = require('../../.ingest-dist/server/minapp-wechat-event.js');

const trigger = 'fixture_wechat_trigger';
const appId = 'fixture-oa';
const payload = { _AppId: appId, MsgType: 'text', Content: 'fixture' };
const data = { subject: 'WeChatMessage', payload };

test('only the platform trigger envelope authenticates a message', () => {
  assert.equal(minappWechatMessage({ eventType: trigger, request: {}, data }, trigger, appId), payload);
  assert.throws(() => minappWechatMessage({ eventType: 'sdk', data: { ...data, eventType: trigger } }, trigger, appId), /Untrusted/);
  assert.throws(() => minappWechatMessage({ eventType: 'sdk', data }, 'sdk', appId), /Untrusted/);
  assert.throws(() => minappWechatMessage({ data }, trigger, appId), /Untrusted/);
});

test('accepts flat events and rejects messages for a different account', () => {
  assert.equal(minappWechatMessage({ eventType: trigger, data: payload }, trigger, appId), payload);
  assert.throws(() => minappWechatMessage({ eventType: trigger, data }, trigger, 'another-oa'), /Invalid/);
  assert.throws(() => minappWechatMessage({ eventType: trigger, data: { subject: 'WeChatMessage' } }, trigger, appId), /Invalid/);
});

test('private inbox acknowledges a replay and propagates an uncommitted write failure', async () => {
  const { minappWechatInbox } = require('../../.ingest-dist/server/minapp-wechat-inbox.js');
  const rows = new Map();
  let outage = false;
  const receive = minappWechatInbox({
    triggerEventType: trigger, appId,
    inbox: {
      async insert(row) {
        if (outage) throw new Error('fixture outage');
        if (rows.has(row.message_key)) throw new Error('unique index');
        rows.set(row.message_key, row);
      },
      async find(key) { return rows.get(key) ?? null; },
    },
  });
  const delivery = id => ({ eventType: trigger, data: {
    subject: 'WeChatMessage',
    payload: { ...payload, FromUserName: 'fixture-sender', MsgId: id },
  } });
  const initial = delivery('18446744073709551615');
  const results = await Promise.all([receive(initial), receive(initial)]);
  assert.deepEqual(results.map(x => x.status).sort(), ['duplicate', 'queued']);
  assert.equal(rows.size, 1);
  outage = true;
  await assert.rejects(receive(delivery('18446744073709551614')), /fixture outage/);
  assert.equal(rows.size, 1);
  await assert.rejects(receive(delivery(Number.MAX_SAFE_INTEGER + 1)), /message ID/);
});

test('binding codes never enter the ordinary WeChat inbox', async () => {
  const { minappWechatInbox } = require('../../.ingest-dist/server/minapp-wechat-inbox.js');
  const receive = minappWechatInbox({
    triggerEventType: trigger, appId,
    inbox: {
      async insert() { assert.fail('binding proof must not be stored in the inbox'); },
      async find() { assert.fail('binding proof must not reach inbox lookup'); },
    },
  });
  const code = 'fixture_code_123';
  const event = { eventType: trigger, data: {
    subject: 'WeChatMessage',
    payload: { ...payload, Content: '绑定 ' + code, MsgId: '4', FromUserName: 'fixture-sender' },
  } };
  await assert.rejects(receive(event), error => /private binding handler/.test(error.message) && !error.message.includes(code));
});

test('official messages form deterministic sync operations without forwarding binding commands', () => {
  const { minappWechatNote } = require('../../.ingest-dist/server/minapp-wechat-note.js');
  const config = { appId, triggerEventType: trigger, now: 1700000000000 };
  const make = (kind, fields) => ({ eventType: trigger, data: { subject: 'WeChatMessage', payload: {
    _AppId: appId, MsgType: kind, FromUserName: 'fixture-sender', MsgId: '18446744073709551615',
    CreateTime: '1700000000', ...fields,
  } } });
  const delivery = make('text', { Content: '阅读资料 https://example.com/article' });
  const row = minappWechatNote(delivery, config);
  assert.match(row.entity_id, /^oa-[a-f0-9]{64}$/);
  assert.deepEqual(minappWechatNote(delivery, config), row);
  const note = JSON.parse(row.body);
  assert.equal(note.source, 'official');
  assert.deepEqual(note.blocks.map(block => block.kind), ['link']);
  assert.match(note.blocks[0].caption, /阅读资料/);
  assert.equal(minappWechatNote(make('text', { Content: '绑定 fixture_code_123' }), config), null);
  assert.equal(minappWechatNote(make('location', { Location_X: '91', Location_Y: '1' }), config), null);
  assert.equal(minappWechatNote(make('image', { MediaId: 'fixture' }), config), null);
  const article = 'https://mp.weixin.qq.com/s/example';
  const articleNote = JSON.parse(minappWechatNote(make('link', { Title: '文章', Description: '摘要', Url: article }), config).body);
  assert.equal(articleNote.title, '文章');
  assert.deepEqual(articleNote.blocks.map(({ kind, url, caption }) => ({ kind, url, caption })),
    [{ kind: 'link', url: article, caption: '摘要' }]);
  const video = 'https://v.qq.com/x/cover/example.html';
  const videoNote = JSON.parse(minappWechatNote(make('link', { Title: '视频', Url: video }), config).body);
  assert.equal(videoNote.blocks[0].kind, 'link');
  assert.equal(videoNote.blocks[0].url, video);
  assert.equal(videoNote.blocks[0].src, '');
});

test('official journal writes owner ACL, recognizes replays and rejects a different owner', async () => {
  const { minappWechatJournal } = require('../../.ingest-dist/server/minapp-wechat-journal.js');
  const id = 'oa-' + 'c'.repeat(64);
  const entry = { operation_id: id, entity_id: id, kind: 'note', action: 'put', body: '{}' };
  let saved;
  class Query {
    compare(key, op, value) { assert.deepEqual([key, op, value], ['operation_id', '=', id]); }
  }
  class TableObject {
    setQuery() { return this; } limit() { return this; }
    async find() { return { data: { objects: saved ? [saved] : [] } }; }
    create() {
      let fields;
      return {
        set(values) { fields = values; },
        async save() { saved = fields; },
      };
    }
  }
  const write = minappWechatJournal({ Query, TableObject }, 'fixture-journal');
  assert.equal(await write(entry, 11), 'saved');
  assert.deepEqual(saved.read_perm, ['user:11']);
  assert.deepEqual(saved.write_perm, ['user:11']);
  assert.equal(await write(entry, 11), 'duplicate');
  await assert.rejects(write(entry, 12), /confirmed account/);
  saved.read_perm = ['user:*'];
  await assert.rejects(write(entry, 11), /confirmed account/);
});
