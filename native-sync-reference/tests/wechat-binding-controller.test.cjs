const test = require('node:test');
const assert = require('node:assert/strict');
const { wechatBindingController } = require('../.ingest-dist/miniprogram/wechat-binding-controller.js');

const code = 'G'.repeat(22), nextCode = 'X'.repeat(22);
const sessionObject = (accountId) => Object.freeze({accountId,scope:'project:environment:'+accountId});
const deferred = () => {
  let resolve;
  const promise = new Promise(r=> { resolve=r; });
  return {promise,resolve};
};
function fixture() {
  let active = sessionObject(1), now=1000;
  let callCount = 0, ownerFlag = false;
  const api = {
    async issue(...args) {
      assert.equal(args.length,0);
      if (ownerFlag) return null;
      return {code:++callCount===1?code:nextCode,expiresAt:now+300000};
    },
    async status(...args) { assert.equal(args.length,0); return {bound:ownerFlag}; },
    async unlink(...args) { assert.equal(args.length,0); ownerFlag=false; return {status:'unbound'}; },
  };
  const sessions = {
    current:()=>active,
    async run(expected, task) {
      if (active!==expected) throw Error('wrong session');
      const value = await task();
      if (active!==expected) throw Error('session changed');
      return value;
    },
  };
  const flow = wechatBindingController(sessions,api,()=>now);
  return {flow,api,sessions,active(v){active=v;},bound(v){ownerFlag=v;},time(v){now=v;}};
}

test('issues, replaces and expires memory-only codes; only confirmed bound state clears a live code', async () => {
  const x = fixture();
  assert.equal((await x.flow.refresh()).status,'unbound');
  const first = await x.flow.issue();
  assert.deepEqual(first.pending,{code,expiresAt:301000});
  assert.equal(Object.isFrozen(first.pending),true);
  assert.equal((await x.flow.refresh()).pending.code,code);
  assert.equal((await x.flow.issue()).pending.code,nextCode);
  x.time(301000);
  assert.equal(x.flow.snapshot().pending,null);
  await x.flow.issue();
  x.bound(true);
  assert.equal((await x.flow.refresh()).status,'bound');
  assert.equal(x.flow.snapshot().pending,null);
});

test('server already bound response is not a stale pending code', async () => {
  const x=fixture();
  await x.flow.issue();
  x.bound(true);
  const state=await x.flow.issue();
  assert.equal(state.status,'bound');
  assert.equal(state.pending,null);
});

test('logout and fresh login to the same numerical account both hide old pending codes', async () => {
  const x=fixture();
  await x.flow.issue();
  x.active(sessionObject(1));
  assert.equal(x.flow.snapshot().pending,null);
  assert.equal(x.flow.snapshot().status,'unknown');
  await x.flow.issue();
  x.active(null);
  assert.equal(x.flow.snapshot().signedIn,false);
  assert.equal((await x.flow.issue()).pending,null);
  assert.equal((await x.flow.refresh()).busy,null);
});

test('late responses after account change or page hiding never restore a code', async () => {
  const x=fixture();
  let first=deferred();x.api.issue=()=>first.promise;
  const pending=x.flow.issue();
  assert.equal(x.flow.snapshot().busy,'issuing');
  x.active(sessionObject(3));
  assert.equal(x.flow.snapshot().pending,null);
  first.resolve({code,expiresAt:301000});
  assert.equal((await pending).pending,null);
  first=deferred();
  const hidden=x.flow.issue();
  x.flow.clear();
  first.resolve({code,expiresAt:301000});
  assert.equal((await hidden).pending,null);
  assert.equal(x.flow.snapshot().pending,null);
});

test('a queued request abandoned before it gets the session lock makes no call', async () => {
  const x=fixture(), before=deferred();
  let calls=0;
  x.api.issue=async()=>{calls++;return {code,expiresAt:301000};};
  x.sessions.run=async (_expected, task)=>{await before.promise;return task();};
  const pending=x.flow.issue();
  x.flow.clear();
  before.resolve();
  await pending;
  assert.equal(calls,0);
});

test('unlink needs a real acknowledgment, does not overlap another request and never reports fake success', async () => {
  const x=fixture();
  x.bound(true);
  await x.flow.refresh();
  x.api.unlink=async()=>({ok:true});
  assert.deepEqual(await x.flow.unlink(),{signedIn:true,status:'unknown',busy:null,pending:null,error:'request_failed'});
  const check=deferred();x.api.status=()=>check.promise;
  const waiting=x.flow.refresh();
  let unlinks=0;x.api.unlink=async()=>{unlinks++;return {status:'unbound'};};
  await x.flow.unlink();
  assert.equal(unlinks,0);
  check.resolve({bound:true});await waiting;
  assert.equal((await x.flow.unlink()).status,'unbound');
  assert.equal(unlinks,1);
});

test('malformed, expired, excessively long lived challenge or malformed refresh fail closed', async () => {
  const x=fixture();
  for (const result of [{code:code+'\n',expiresAt:301000},{code,expiresAt:999},{code,expiresAt:99999999},{code:123,expiresAt:301000}]) {
    x.api.issue=async()=>result;
    const state=await x.flow.issue();
    assert.equal(state.pending,null);
    assert.equal(state.error,'request_failed');
  }
  x.api.status=async()=>({bound:'true'});
  assert.equal((await x.flow.refresh()).status,'unknown');
});

test('existing baasSession logout immediately hides a code while the SDK waits for an in-flight call', async () => {
  const { baasSession } = require('../.ingest-dist/miniprogram/baas-session.js');
  const storage=new Map(), first=deferred();
  let requests=0, logouts=0;
  const sdk={
    init(){},
    auth:{
      loginWithWechat:async()=>({id:42}),
      getCurrentUser:async()=>({id:42}),
      logout:async()=>{logouts++;},
    },
  };
  const existing=baasSession(sdk,{clientId:'fixture',environmentId:'sandbox'},{
    read:key=>storage.get(key),write:(key,value)=>storage.set(key,value),
  });
  const a=wechatBindingController(existing,{
    issue:async()=>{requests++;return {code,expiresAt:301000};},
    status:()=>first.promise,unlink:async()=>({status:'unbound'}),
  },()=>1000);
  await existing.wechat();
  await a.issue();
  const outstanding=a.refresh();
  await Promise.resolve();
  const logout=existing.logout();
  assert.equal(a.snapshot().signedIn,false);
  assert.equal(a.snapshot().pending,null);
  assert.equal(logouts,0);
  first.resolve({bound:false});
  assert.equal((await outstanding).pending,null);
  await logout;
  assert.equal(logouts,1);
  assert.equal(requests,1);
});
