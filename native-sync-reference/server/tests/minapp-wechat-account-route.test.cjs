const test = require('node:test');
const assert = require('node:assert/strict');
const { wechatAccountRoute } = require('../../.ingest-dist/server/minapp-wechat-account-route.js');
const { wechatBindingController } = require('../../.ingest-dist/miniprogram/core/wechat-binding-controller.js');

function fixture() {
  const namespaces=new Map();
  const faults={write:false,unscopedRead:false};
  let queue=Promise.resolve(), now=100000;
  const empty=()=>({challenges:new Map(),links:new Map(),notes:new Map()});
  const store={
    atomic(scope,operation) {
      const current=queue.then(async()=>{
        const base=namespaces.get(scope)??empty();
        const challenges=new Map(base.challenges), links=new Map(base.links), notes=new Map(base.notes);
        const tx={
          async challengeByHash(hash){return [...challenges.values()].find(c=>c.tokenHash===hash)??null;},
          async replaceChallenge(challenge){challenges.set(challenge.account,challenge);},
          async removeChallenge(account){challenges.delete(account);},
          async linkByAccount(account){return links.get(account)??null;},
          async linkBySender(key){return [...links.values()].find(l=>l.senderKey===key)??null;},
          async insertLink(link){
            if(links.has(link.account)||[...links.values()].some(l=>l.senderKey===link.senderKey))throw Error('non-unique');
            links.set(link.account,link);
          },
          async removeLink(account){links.delete(account);},
          async findOwned(key){return notes.get(key)??null;},
          async insertOwned(row){
            if(notes.has(row.message_key))throw Error('existing key');
            if(faults.write)throw Error('fixture write refusal');
            notes.set(row.message_key,row);
          },
          async listOwned(account,limit){
            return [...notes.values()].filter(r=>faults.unscopedRead||r.account===account).slice(0,limit);
          },
        };
        const value=await operation(tx);
        namespaces.set(scope,{challenges,links,notes});
        return value;
      });
      queue=current.catch(()=>{});
      return current;
    },
  };
  return {
    api(account,scope='fixture') {
      return wechatAccountRoute(store,{scope,secret:Buffer.alloc(32,7),triggerEventType:'fixture_trigger',appId:'wx0123456789abcdef',now:()=>now},async()=>account?{account}:null);
    },
    setNow(value){now=value;}, now:()=>now,
    state(scope='fixture'){return namespaces.get(scope)??empty();},
    faults,
  };
}
const event=(content, options={})=>({
  eventType:options.eventType??'fixture_trigger',
  request:{},
  data:{subject:options.subject??'WeChatMessage',payload:{
    _AppId:options.appId??'wx0123456789abcdef',MsgType:options.type??'text',FromUserName:options.sender??'senderA',
    MsgId:options.msgId??'18446744073709551615',CreateTime:options.created??102,Content:content,
    ...(options.extra??{}),
  }},
});
const bindCmd=code=>'绑定 '+code;

test('verified controller issues code, WeChat redemption binds, first account sees note and second account and namespace do not', async () => {
  const f=fixture(), route=f.api('accountA'), loggedIn={accountId:1,scope:'fixture:accountA'};
  const pageState=wechatBindingController({current:()=>loggedIn,run:(_session,operation)=>operation()},route,f.now);
  assert.equal((await pageState.refresh()).status,'unbound');
  const code=(await pageState.issue()).pending.code;
  assert.equal((await route.receive(event(bindCmd(code)))).status,'bound');
  assert.equal((await pageState.refresh()).status,'bound');
  assert.equal(f.state().notes.size,0);
  f.setNow(102000);
  const note=event('测试记录',{extra:{OpenId:'not exposed',account:'accountB'}});
  const concurrent=await Promise.all([route.receive(note),route.receive(note)]);
  assert.deepEqual(concurrent.map(x=>x.status).sort(),['duplicate','queued']);
  const list=await route.listText('accountB'); // ignored; server verification owns the query
  assert.deepEqual(list,[{key:[...f.state().notes.keys()][0],text:'测试记录'}]);
  assert.deepEqual(await f.api('accountB').listText(),[]);
  assert.deepEqual(await f.api('accountA','another_namespace').listText(),[]);
  await assert.rejects(f.api(null).listText(),/Invalid authenticated identity/);
  f.faults.unscopedRead=true;
  await assert.rejects(f.api('accountB').listText(),/unscoped/);
});

test('wrong source, wrong subject, wrong account ID of official app and wrong namespace cannot consume the code', async () => {
  const f=fixture(), route=f.api('accountA');
  const command=bindCmd((await route.issue()).code);
  await assert.rejects(route.receive(event(command,{eventType:'sdk',extra:{eventType:'fixture_trigger'}})));
  await assert.rejects(route.receive(event(command,{subject:'IncomingWebHook'})));
  await assert.rejects(route.receive(event(command,{appId:'wrong'})));
  assert.equal((await f.api('accountA','wrong_scope').receive(event(command))).status,'unavailable');
  assert.equal((await route.receive(event(' '+command))).status,'unavailable');
  assert.equal(f.state().notes.size,0);
  assert.equal((await route.receive(event(command))).status,'bound');
});

test('unlinked and delayed messages do not backfill, and rebinding to a second account does not transfer stored notes', async () => {
  const f=fixture(), a=f.api('accountA'), b=f.api('accountB');
  assert.equal((await a.receive(event('before link',{created:99,msgId:'1'}))).status,'waiting_binding');
  await a.receive(event(bindCmd((await a.issue()).code)));
  f.setNow(102000);
  assert.equal((await a.receive(event('before link',{created:99,msgId:'1'}))).status,'older_than_binding');
  assert.equal((await a.receive(event('same second',{created:100,msgId:'2'}))).status,'older_than_binding');
  assert.equal((await a.receive(event('owned by A',{created:102,msgId:'3'}))).status,'queued');
  assert.deepEqual(await a.unlink(),{status:'unbound'});
  assert.equal((await a.receive(event('sent during gap',{created:102,msgId:'4'}))).status,'waiting_binding');
  f.setNow(103000);
  assert.equal((await b.receive(event(bindCmd((await b.issue()).code)))).status,'bound');
  f.setNow(104000);
  assert.equal((await b.receive(event('owned by A',{created:102,msgId:'3'}))).status,'older_than_binding');
  assert.equal((await b.receive(event('reassigned timestamp refused by key',{created:104,msgId:'3'}))).status,'duplicate');
  assert.equal((await b.receive(event('now owned by B',{created:104,msgId:'5'}))).status,'queued');
  assert.deepEqual((await a.listText()).map(r=>r.text),['owned by A']);
  assert.deepEqual((await b.listText()).map(r=>r.text),['now owned by B']);
});

test('database rejection does not acknowledge, then retry succeeds; media and bad timestamps are not made into text', async () => {
  const f=fixture(), route=f.api('accountA');
  await route.receive(event(bindCmd((await route.issue()).code)));
  f.setNow(102000);
  assert.equal((await route.receive(event('not a text note',{type:'image'}))).status,'ignored');
  await assert.rejects(route.receive(event('bad time',{created:'missing'})),/timestamp/);
  f.faults.write=true;
  await assert.rejects(route.receive(event('will retry')),/refusal/);
  assert.equal(f.state().notes.size,0);
  f.faults.write=false;
  assert.equal((await route.receive(event('will retry'))).status,'queued');
});

test('if unlink is serialized first, concurrent trusted delivery cannot write back to the old account', async () => {
  const f=fixture(), route=f.api('accountA');
  await route.receive(event(bindCmd((await route.issue()).code)));
  f.setNow(102000);
  const revoked=route.unlink();
  // Unlink has authenticated and queued the store transaction before delivery.
  await Promise.resolve();
  await Promise.resolve();
  const delivered=route.receive(event('during unlink'));
  assert.deepEqual(await revoked,{status:'unbound'});
  assert.equal((await delivered).status,'waiting_binding');
  assert.deepEqual(await route.listText(),[]);
});

test('binding typo and historical control-shaped notes never surface to an account', async () => {
  const f=fixture(), route=f.api('accountA');
  const code=(await route.issue()).code;
  assert.equal((await route.receive(event(bindCmd(code)))).status,'bound');
  f.setNow(102000);
  for (const content of ['绑定：'+code,'绑定:'+code,'绑定'+code]) {
    assert.equal((await route.receive(event(content))).status,'unavailable');
  }
  assert.equal(f.state().notes.size,0);
  f.state().notes.set('old',{account:'accountA',message_key:'old',msg_type:'text',body:JSON.stringify({Content:'绑定：'+code})});
  assert.equal((await route.receive(event('绑定银行卡后记得关提醒'))).status,'queued');
  assert.deepEqual((await route.listText()).map(r=>r.text),['绑定银行卡后记得关提醒']);
});
