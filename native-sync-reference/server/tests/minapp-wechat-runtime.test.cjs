const test = require('node:test');
const assert = require('node:assert/strict');
const { main, makeMain, minappWechatRuntime } = require('../../.ingest-dist/server/minapp-wechat-runtime.js');

const appId = 'wx0123456789abcdef';
const options = { mode: 'live', privateAclVerified: true, triggerEventType: 'fixture_trigger', appId };
const payload = { _AppId: appId, MsgType: 'text', FromUserName: 'sender-private', MsgId: '18446744073709551615', Content: 'secret body' };
const fixture = { eventType: 'fixture_trigger', request: {}, data: { subject: 'WeChatMessage', payload } };
const call = (handler, event) => new Promise((ok, fail) => handler(event, (err, result) => err ? fail(err) : ok(result)));

function mockSDK() {
  const rows = new Map(), stats = { create: 0, find: 0 }, options = { partial: false, unavailable: false, verifyAbsent: false };
  class Query {
    compare(field, op, key) {
      assert.equal(field, 'message_key'); assert.equal(op, '=');
      assert.match(key, /^[a-f0-9]{64}$/); this.key = key;
    }
  }
  class TableObject {
    constructor(name) { assert.equal(name, 'cornotes_wechat_inbox'); }
    create() {
      stats.create++;
      let item;
      return {
        set(row) {
          assert.deepEqual(Object.keys(row).sort(), ['body','message_key','msg_type']);
          item = row;
        },
        async save() {
          if (options.unavailable || rows.has(item.message_key)) throw new Error('including secret body');
          const body = options.partial ? '' : item.body;
          const row = {...item, body};
          rows.set(row.message_key, row);
          return {statusCode: 201, data: row};
        },
      };
    }
    setQuery(query) { this.key = query.key; return this; }
    limit(n) { assert.equal(n, 2); return this; }
    async find() {
      stats.find++;
      if (options.verifyAbsent) throw new Error('read unavailable');
      const row = rows.get(this.key);
      return {data: {objects: row ? [row] : []}};
    }
  }
  return {sdk: {TableObject, Query}, rows, stats, options};
}

test('single-file handler is disabled by default', async () => {
  await assert.rejects(call(main, fixture), /invocation failed/);
  const cloud = require('../../.ingest-dist/server/cornotes-wechat-cloud.js');
  await assert.rejects(call(cloud.main, fixture), /invocation failed/);
});

test('probe reports only sanitized outer metadata, and does not touch the SDK', async () => {
  const d = mockSDK(), logs = [];
  const runtime = minappWechatRuntime({...options, mode: 'probe'}, d.sdk, (...args) => logs.push(args));
  assert.deepEqual(await runtime(fixture), {status: 'probe_only'});
  assert.deepEqual(await runtime({...fixture, eventType: 'bad\nmalicious value'}), {status: 'probe_only'});
  assert.deepEqual(logs, [
    ['cornotes-wechat-envelope',{eventType:'fixture_trigger',hasWeChatMessageSubject:true,hasObjectPayload:true}],
    ['cornotes-wechat-envelope',{eventType:'missing-or-invalid',hasWeChatMessageSubject:true,hasObjectPayload:true}],
  ]);
  assert.equal(d.stats.create,0);
  assert.doesNotMatch(JSON.stringify(logs), /secret body|sender-private|0123456789abcdef|184467/);
});

test('trusted V2 invocation with request metadata queues privately and deduplicates concurrent writes', async () => {
  const d = mockSDK(), handler = makeMain(minappWechatRuntime(options,d.sdk));
  const outcomes = await Promise.all([call(handler,fixture),call(handler,fixture)]);
  assert.deepEqual(outcomes.map(x=>x.status).sort(),['duplicate','queued']);
  assert.equal(d.rows.size,1);
  assert.equal(d.stats.find,1);
  assert.deepEqual(await call(handler,{...fixture,data:{...fixture.data,payload:{Content:'secret body',...payload}}}),{status:'duplicate'});
  await assert.rejects(call(handler,{...fixture,data:{...fixture.data,payload:{...payload,Content:'different data'}}}),/invocation failed/);
});

test('clients, unexpected app ids, and unverified ACL cannot write', async () => {
  const d = mockSDK(), handler = makeMain(minappWechatRuntime(options,d.sdk));
  await assert.rejects(call(handler,{eventType:'sdk',data:{...fixture.data,eventType:'fixture_trigger'}}));
  await assert.rejects(call(handler,{...fixture,data:{...fixture.data,payload:{...payload,_AppId:'different'}}}));
  await assert.rejects(call(handler,{...fixture,data:payload}));
  await assert.rejects(call(handler,{...fixture,data:{subject:'IncomingWebHook',payload:{...fixture.data}}}));

  await assert.rejects(call(makeMain(minappWechatRuntime({...options,privateAclVerified:false},d.sdk)),fixture));
  await assert.rejects(call(makeMain(minappWechatRuntime({...options,triggerEventType:'sdk'},d.sdk)),{...fixture,eventType:'sdk'}));
  assert.deepEqual(d.stats,{create:0,find:0});
});

test('partial save and unverifiable failure do not acknowledge data, and callbacks omit private fields', async () => {
  const d = mockSDK(), handler = makeMain(minappWechatRuntime(options,d.sdk));
  d.options.partial=true;
  await assert.rejects(call(handler,fixture),{message:'WeChat inbox invocation failed'});
  assert.equal(d.rows.size,1);
  await assert.rejects(call(handler,fixture),{message:'WeChat inbox invocation failed'});
  d.options.partial=false;
  d.options.unavailable=true;
  d.options.verifyAbsent=true;
  await assert.rejects(call(handler,{...fixture,data:{...fixture.data,payload:{...payload,MsgId:'42'}}}),{message:'WeChat inbox invocation failed'});
});
