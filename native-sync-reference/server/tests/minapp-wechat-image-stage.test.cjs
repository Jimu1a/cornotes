const test=require('node:test');
const assert=require('node:assert/strict');
const {wechatBinding}=require('../../.ingest-dist/server/minapp-wechat-binding.js');
const {wechatImageStage,MAX_IMAGE_BYTES}=require('../../.ingest-dist/server/minapp-wechat-image-stage.js');
// Known tiny PNG fixture. This test validates type sniffing, not full decoding.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rV8AAAAASUVORK5CYII=','base64');
const partial=Buffer.concat([png.subarray(0,20),Buffer.from('not the rest')]);
const getEvent=(overrides={})=>({
  eventType:overrides.eventType??'fixture_trigger',
  data:{subject:overrides.subject??'WeChatMessage',payload:{
    _AppId:'wxfakefixture',FromUserName:'senderA',MsgType:'image',MediaId:'MEDIA_opaque',MsgId:'18446744073709551615',
    CreateTime:102,PicUrl:'https://example.invalid/never-fetch',...overrides.payload,
  }},
});
const dfd=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};};
function fixture() {
  let queue=Promise.resolve(),time=100000,blobCounter=0;
  let rows=new Map(), buckets=new Map();
  const stats={fetchIds:[],reads:0,cleanup:0}, faults={insertImage:false,ack:false,unscopedRead:false,remove:false,readDatabase:false};
  const source={chunks:()=>[png.subarray(0,10),png.subarray(10)],beforeFetch:undefined};
  const store={
    atomic(scope,operation) {
      const queued=queue.then(async()=>{
        if(faults.readDatabase)throw Error('offline');
        const base=rows.get(scope)??{challenge:new Map(),links:new Map(),images:new Map()};
        const challenge=new Map(base.challenge),links=new Map(base.links),images=new Map(base.images);
        let inserted=false;
        const tx={
          async challengeByHash(h){return [...challenge.values()].find(c=>c.tokenHash===h)??null;},
          async replaceChallenge(c){challenge.set(c.account,c);},
          async removeChallenge(account){challenge.delete(account);},
          async linkByAccount(account){return links.get(account)??null;},
          async linkBySender(sk){return [...links.values()].find(l=>l.senderKey===sk)??null;},
          async insertLink(l){links.set(l.account,l);},
          async removeLink(account){links.delete(account);},
          async findImage(key){return images.get(key)??null;},
          async insertImage(row){if(faults.insertImage)throw Error('write refused'); if(images.has(row.key))throw Error('duplicate'); images.set(row.key,row);inserted=true;},
          async listImages(account,n){return [...images.values()].filter(r=>r.account===account||faults.unscopedRead).slice(0,n);},
        };
        const value=await operation(tx);
        rows.set(scope,{challenge,links,images});
        if(inserted&&faults.ack)throw Error('ack lost');
        return value;
      });
      queue=queued.catch(()=>{});
      return queued;
    },
  };
  const bucket=scope=>{
    if(!buckets.has(scope))buckets.set(scope,new Map());
    return buckets.get(scope);
  };
  const blobStore={
    async put(scope,input) {const id='private_'+(++blobCounter);bucket(scope).set(id,{...input,bytes:Buffer.from(input.bytes)});return id;},
    async get(scope,id,maxBytes){stats.reads++;const item=bucket(scope).get(id);return item&&item.expiresAt>time&&item.bytes.length<=maxBytes?item.bytes:null;},
    async remove(scope,id){stats.cleanup++;if(faults.remove)throw Error('ttl fallback');bucket(scope).delete(id);},
  };
  const media={
    async fetchByMediaId(...args) {
      assert.equal(args.length,1);
      const [id]=args;
      stats.fetchIds.push(id);
      if(source.beforeFetch)await source.beforeFetch();
      return (async function*(){for(const chunk of source.chunks())yield chunk;})();
    },
  };
  const config=scope=>({scope,secret:Buffer.alloc(32,7),triggerEventType:'fixture_trigger',appId:'wxfakefixture',now:()=>time});
  return {
    api(account,scope='fixture'){return wechatImageStage(store,blobStore,media,config(scope),async()=>account?{account}:null);},
    binding(scope='fixture'){return wechatBinding(store,config(scope));},
    setNow(v){time=v;},stats,faults,source,bucket,
  };
}
async function link(f,account='accountA',sender='senderA'){
  const bind=f.binding();
  return bind.redeem(sender,'绑定 '+(await bind.issue(account)).code);
}

test('verified bound image is private, retrievable by owner only, and fetch uses only the opaque MediaId',async()=>{
  const f=fixture(),a=f.api('accountA');
  assert.equal((await a.receive(getEvent())).status,'waiting_binding');
  assert.equal(f.stats.fetchIds.length,0);
  assert.equal(await link(f),'bound');
  f.setNow(102000);
  assert.equal((await a.receive(getEvent())).status,'staged');
  assert.deepEqual(f.stats.fetchIds,['MEDIA_opaque']);
  const list=await a.list();
  assert.equal(list.length,1);
  assert.equal(list[0].mime,'image/png');
  assert.equal('blob' in list[0],false);
  assert.deepEqual(await a.read(list[0].key),{mime:'image/png',bytes:png});
  assert.equal(await f.api('accountB').read(list[0].key),null);
  assert.equal(await f.api('accountA','another_namespace').read(list[0].key),null);
  assert.deepEqual(await f.api('accountB').list(),[]);
  await assert.rejects(f.api(null).read(list[0].key));
  assert.equal(f.stats.reads,1);
  f.faults.unscopedRead=true;
  await assert.rejects(f.api('accountB').list(),/Unscoped/);
  f.setNow(list[0].expiresAt);
  assert.equal(await a.read(list[0].key),null);
  assert.deepEqual(await a.list(),[]);
});

test('rejects unauthorized source, malformed IDs, non-raster, incomplete data and oversized input before object write',async()=>{
  const f=fixture(),a=f.api('accountA');
  await link(f);f.setNow(102000);
  await assert.rejects(a.receive(getEvent({eventType:'sdk',payload:{eventType:'fixture_trigger'}})));
  await assert.rejects(a.receive(getEvent({subject:'IncomingWebHook'})));
  await assert.rejects(a.receive(getEvent({payload:{_AppId:'other'}})));
  await assert.rejects(a.receive(getEvent({payload:{MediaId:'https://example.invalid/a'}})));
  await assert.rejects(a.receive(getEvent({payload:{MsgId:1e30}})));
  assert.equal(f.stats.fetchIds.length,0);
  for(const sample of [Buffer.from('<html>bad</html>'),partial,Buffer.alloc(MAX_IMAGE_BYTES+1)]) {
    f.source.chunks=()=>[sample];
    await assert.rejects(a.receive(getEvent()),/invalid image|limit/);
  }
  assert.equal(f.bucket('fixture').size,0);
  assert.deepEqual(await a.list(),[]);
});

test('concurrent image dedupe keeps one private object and removes the losing staged object',async()=>{
  const f=fixture(),a=f.api('accountA'),both=dfd();
  let requests=0;
  f.source.beforeFetch=async()=>{if(++requests===2)both.resolve();await both.promise;};
  await link(f);f.setNow(102000);
  const two=await Promise.all([a.receive(getEvent()),a.receive(getEvent())]);
  assert.deepEqual(two.map(x=>x.status).sort(),['duplicate','staged']);
  assert.equal(f.bucket('fixture').size,1);
  assert.equal(f.stats.cleanup,1);
  assert.equal((await a.receive(getEvent())).status,'duplicate');
  assert.equal(f.stats.fetchIds.length,2);
});

test('unlink and rebind during download does not misattribute to either account',async()=>{
  const f=fixture(),a=f.api('accountA'),started=dfd(),later=dfd();
  await link(f);f.setNow(102000);
  f.source.beforeFetch=async()=>{started.resolve();await later.promise;};
  const receiving=a.receive(getEvent());
  await started.promise;
  await f.binding().revoke('accountA');
  assert.equal(await link(f,'accountB'),'bound');
  later.resolve();
  assert.equal((await receiving).status,'binding_changed');
  assert.equal(f.bucket('fixture').size,0);
  assert.deepEqual(await a.list(),[]);
  assert.deepEqual(await f.api('accountB').list(),[]);
  assert.equal((await f.api('accountB').receive(getEvent())).status,'older_than_binding');
});

test('write failure rolls back private candidate; lost acknowledgement does not delete a committed image',async()=>{
  const f=fixture(),a=f.api('accountA');
  await link(f);f.setNow(102000);
  f.faults.insertImage=true;
  await assert.rejects(a.receive(getEvent()),/not confirmed/);
  assert.equal(f.bucket('fixture').size,0);
  f.faults.insertImage=false;f.faults.ack=true;
  assert.equal((await a.receive(getEvent())).status,'staged');
  assert.equal(f.bucket('fixture').size,1);
  assert.equal((await a.list()).length,1);
});

test('private TTL is a bounded backstop when orphan deletion is temporarily unavailable',async()=>{
  const f=fixture(),a=f.api('accountA');
  await link(f);f.setNow(102000);
  f.faults.insertImage=true;f.faults.remove=true;
  await assert.rejects(a.receive(getEvent()),/not confirmed/);
  const object=[...f.bucket('fixture').values()][0];
  assert.ok(object && object.expiresAt===102000+60*60*1000);
  assert.deepEqual(await a.list(),[]);
  assert.equal(f.stats.cleanup,1);
});
