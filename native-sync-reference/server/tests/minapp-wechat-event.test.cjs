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

test('raw WeChat ingress never writes binding controls, including malformed ones', async () => {
  const { minappWechatInbox } = require('../../.ingest-dist/server/minapp-wechat-inbox.js');
  const code = 'abcdefghijklmnopqrstuv';
  const writes = [];
  const receive = minappWechatInbox({ triggerEventType: trigger, appId, inbox: {
    async insert(row) { writes.push(row); },
    async find() { return null; },
  } });
  const delivery = Content => ({ eventType: trigger, data: { subject: 'WeChatMessage',
    payload: { ...payload, FromUserName: 'fixture-sender', MsgId: '18446744073709551615', Content },
  } });
  for (const text of ['绑定 '+code, '  绑定：'+code, '绑定:'+code, '绑定'+code, '绑定']) {
    assert.deepEqual(await receive(delivery(text)), {status:'ignored'});
  }
  assert.equal(writes.length,0);
  await assert.rejects(receive({...delivery('绑定 '+code),eventType:'sdk'}), /Untrusted/);
  assert.deepEqual(await receive(delivery('绑定银行卡后记得关闭短信提醒')), {status:'queued'});
  assert.equal(writes.length,1);
  assert.equal(JSON.parse(writes[0].body).Content,'绑定银行卡后记得关闭短信提醒');
});
