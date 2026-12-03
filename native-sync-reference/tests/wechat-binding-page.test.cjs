const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let registration;
global.Page = value => { registration=value; };
const { makeBindingPage } = require('../.ingest-dist/binding-page/pages/wechat-binding/page.js');
delete global.Page;
const { wechatBindingController } = require('../.ingest-dist/binding-page/core/wechat-binding-controller.js');
const root=path.join(__dirname,'..','miniprogram','pages','wechat-binding');
const code = 'G'.repeat(22);
const sessionObject = accountId => Object.freeze({accountId,scope:'project:environment:'+accountId});
const deferred = () => {
  let resolve;
  const promise = new Promise(r=> { resolve=r; });
  return {promise,resolve};
};
function fixture({ mounted=true, initiallyBound=false }={}) {
  let active = sessionObject(1), stamp=1000, bound=initiallyBound;
  const calls={issue:0,status:0,unlink:0}, intervals=new Set();
  const api={
    issue:async()=>{calls.issue++;return {code,expiresAt:301000};},
    status:async()=>{calls.status++;return {bound};},
    unlink:async()=>{calls.unlink++;bound=false;return {status:'unbound'};},
  };
  const session={
    current:()=>active,
    async run(expected,task) {
      if(active!==expected)throw Error('wrong session');
      const value=await task();
      if(active!==expected)throw Error('session changed');
      return value;
    },
  };
  const controller=wechatBindingController(session,api,()=>stamp);
  let ask=async()=>true, confirms=0;
  const deps={
    resolve:()=>mounted?{session,controller}:null,
    now:()=>stamp,
    startTicker(cb){intervals.add(cb);return cb;},
    stopTicker(cb){intervals.delete(cb);},
    confirmUnlink:()=>{confirms++;return ask();},
  };
  const definition=makeBindingPage(deps);
  const page={...definition,setData(next){this.data=next;}};
  return {page,calls,intervals,api,active(v){active=v;},bound(v){bound=v;},time(v){stamp=v;},
    ask(v){ask=v;},confirms:()=>confirms,tick:()=>intervals.forEach(cb=>cb())};
}

test('page registers matching native handler hooks and template metadata', () => {
  assert.equal(typeof registration.onShow,'function');
  const template=fs.readFileSync(path.join(root,'page.wxml'),'utf8');
  for(const [,handler] of template.matchAll(/bindtap="([^"]+)"/g)) assert.equal(typeof registration[handler],'function');
  assert.match(fs.readFileSync(path.join(root,'page.wxss'),'utf8'), /#ff765b/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'page.json'),'utf8')).navigationBarTitleText,'绑定微信公众号');
});

test('missing mount or missing authenticated session sends no requests', async () => {
  for (const mounted of [false,true]) {
    const x=fixture({mounted});x.active(null);
    await x.page.onShow();
    assert.equal(x.page.data.available,mounted);
    assert.equal(x.page.data.signedIn,false);
    await x.page.onIssue();await x.page.onRefresh();await x.page.onUnlink();
    assert.deepEqual(x.calls,{issue:0,status:0,unlink:0});
  }
});

test('shows a real code only after requested, counts down locally, and never polls the server', async () => {
  const x=fixture();
  await x.page.onShow();
  assert.equal(x.calls.status,1);
  assert.equal(x.page.data.code,'');
  await x.page.onIssue();
  assert.equal(x.page.data.code,code);
  assert.equal(x.page.data.left,300);
  x.time(300001);x.tick();
  assert.equal(x.page.data.left,1);
  x.time(301000);x.tick();
  assert.equal(x.page.data.code,'');
  assert.equal(x.page.data.left,0);
  assert.equal(x.calls.status,1);
  x.page.onHide();
  assert.equal(x.intervals.size,0);
});

test('a late result cannot restore a code after hide, unload, logout or account switch', async () => {
  for (const transition of ['hide','unload','logout','switch']) {
    const x=fixture();
    await x.page.onShow();
    const response=deferred();x.api.issue=()=>response.promise;
    const pending=x.page.onIssue();
    assert.equal(x.page.data.busy,'issuing');
    if(transition==='hide')x.page.onHide();
    if(transition==='unload')x.page.onUnload();
    if(transition==='logout') {x.active(null);x.page.onWechatBindingSessionChanged();}
    if(transition==='switch') {x.active(sessionObject(3));x.page.onWechatBindingSessionChanged();}
    response.resolve({code,expiresAt:301000});
    await pending;
    assert.equal(x.page.data.code,'');
  }
});

test('user must confirm unlink for this exact login, with one modal even on double tap', async () => {
  const x=fixture({initiallyBound:true});
  await x.page.onShow();assert.equal(x.page.data.status,'bound');
  const request=deferred();x.ask(()=>request.promise);
  const first=x.page.onUnlink();
  await x.page.onUnlink();
  assert.equal(x.confirms(),1);
  x.active(sessionObject(1)); // same numeric account, different authenticated session
  request.resolve(true);
  await first;
  assert.equal(x.calls.unlink,0);
  await x.page.onRefresh();
  x.ask(async()=>false);await x.page.onUnlink();
  assert.equal(x.calls.unlink,0);
  x.ask(async()=>true);await x.page.onUnlink();
  assert.equal(x.calls.unlink,1);
  assert.equal(x.page.data.status,'unbound');
});

test('a failed unlink acknowledgement is shown as unknown, not successfully unbound', async () => {
  const x=fixture({initiallyBound:true});
  await x.page.onShow();
  x.api.unlink=async()=>({ok:true});
  await x.page.onUnlink();
  assert.equal(x.page.data.status,'unknown');
  assert.match(x.page.data.warning,/未确认/);
});
