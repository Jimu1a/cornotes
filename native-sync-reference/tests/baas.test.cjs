const test=require('node:test');
const assert=require('node:assert/strict');
const {baasSession}=require('../dist/core/baas-session.js');
const {baasOutbox}=require('../dist/core/baas-outbox.js');
const {baasTable}=require('../dist/core/baas-table.js');
const {notebookChanges,replayNotebook}=require('../dist/core/baas-notebook.js');
const {block,empty}=require('../dist/core/model.js');
const cfg={clientId:'test-client',environmentId:'qa-env'};
function fixture(){
  const values=new Map(), storage={read:k=>values.get(k),write:(k,v)=>values.set(k,structuredClone(v))};
  const calls=[];
  let id=0;
  const sdk={init:(...args)=>calls.push(args),auth:{
    loginWithWechat:async(d,o)=>{calls.push([d,o]);return {id:(id=11)};},
    login:async(f)=>{calls.push(Object.keys(f));return {id:(id=12)};},
    register:async(f)=>{calls.push(Object.keys(f));return {id:(id=13)};},
    getCurrentUser:async()=>({id}),
    logout:async()=>{id=0;},
  }};
  return {storage,values,sdk,calls};
}
const op={operationId:'capture-001',entityId:'note-1',kind:'note',action:'put',body:{title:'我的记录'}};
test('Zhixiaoyun auth disables implicit login, uses explicit registration and restores only the same principal',async()=>{
  const {storage,sdk,calls,values}=fixture();
  assert.throws(()=>baasSession(sdk,{...cfg,environmentId:'production'},storage),/测试/);
  const first=baasSession(sdk,cfg,storage);
  assert.equal(await first.restore(),null);
  const wx=await first.wechat();assert.equal(wx.accountId,11);assert.equal(calls[0][1].autoLogin,false);
  assert.deepEqual(calls[1],[null,{createUser:false}]);
  const registered=await first.register('sample','fixture-only');assert.equal(registered.accountId,13);
  const restarted=baasSession(sdk,cfg,storage);assert.equal((await restarted.restore()).accountId,13);
  await restarted.logout();assert.equal(await baasSession(sdk,cfg,storage).restore(),null);
  assert(!JSON.stringify(Array.from(values.values())).includes('fixture-only'));
});
test('offline outbox survives a restart, rejects another owner and retries the same operation',async()=>{
  const {storage,sdk}=fixture(), auth=baasSession(sdk,cfg,storage);
  const a=await auth.wechat(), one=baasOutbox(storage,auth,()=>[]);
  one.commit(a,[op.body],[op]);
  await assert.rejects(one.flush(a,{append:async()=>{throw Error('offline');}}),/offline/);
  assert.equal(one.pendingCount(a),1);
  const b=await auth.password('other','fixture-only');
  assert.throws(()=>one.load(a),/无权/);assert.deepEqual(one.load(b),[]);
  const a2=await auth.wechat(), restarted=baasOutbox(storage,auth,()=>[]);
  await assert.rejects(restarted.flush(a2,{append:async()=>({operationId:op.operationId,createdBy:12})}),/归属/);
  assert.equal(restarted.pendingCount(a2),1);
  await restarted.flush(a2,{append:async(change,owner)=>{
    assert.equal(change.operationId,op.operationId);return {operationId:change.operationId,createdBy:owner};
  }});
  assert.equal(restarted.pendingCount(a2),0);
});
test('switching accounts waits for a running write and rejects the old result',async()=>{
  const {storage,sdk}=fixture(), auth=baasSession(sdk,cfg,storage);
  const owner=await auth.wechat();
  let finish,start;
  const started=new Promise(r=>{start=r;});
  const write=auth.run(owner,()=>{start();return new Promise(r=>{finish=r;});});
  await started;
  const switchAccount=auth.password('other','fixture-only');
  assert.equal(auth.current(),null);
  finish('old result');
  await assert.rejects(write,/变化/);
  assert.equal((await switchAccount).accountId,12);
});
test('real SDK table contract omits client owner/ACL and rejects mismatched rows and unverified media',async()=>{
  let row, owner=11, writes=0;
  const transport=baasTable({Query:class{compare(){}},TableObject:class{
    setQuery(){return this;} limit(){return this;} async find(){return {data:{objects:row?[row]:[]}};}
    create(){return {set(fields){
      assert(!('created_by' in fields));assert(!('read_perm' in fields));assert(!('write_perm' in fields));
      return {save:async()=>{writes++;row={...fields,created_by:owner};return {data:row};}};
    }};}
  }},'cornotes_sync_ops');
  await assert.rejects(transport.append({...op,body:{blocks:[{src:'wxfile://private.png'}]}},11),/私有媒体/);
  assert.equal(writes,0);
  assert.equal((await transport.append(op,11)).createdBy,11);
  assert.equal((await transport.append(op,11)).operationId,op.operationId);
  assert.equal(writes,1);
  await assert.rejects(transport.append(op,12),/归属/);
});
test('another device reconstructs a text notebook and memberships; private files and pending edits are not overwritten',()=>{
  const text={id:'n1',title:'最近',source:'mini',createdAt:1,updatedAt:1,originals:[],blocks:[block('text',{text:'内容'},'b1')]};
  const image={...text,id:'n2',blocks:[block('image',{src:'wxfile://old-private'},'b2')]};
  const group={id:'g1',name:'分组',kind:'text'},membership={groupId:'g1',noteId:'n1',blockId:'b1'};
  const next={...empty,notes:[text,image],groups:[group],memberships:[membership]};
  const changes=notebookChanges(empty,next);
  assert.deepEqual(changes.map(c=>c.kind),['group','note','membership']);
  const restored=replayNotebook(empty,changes,[]);
  assert.deepEqual(restored.notes,[text]);assert.deepEqual(restored.memberships,[membership]);
  const local={...next,notes:[{...text,title:'未补传'},image]};
  const pending=notebookChanges(next,local);
  assert.deepEqual(replayNotebook(local,changes,pending).notes,local.notes);
});

test('a failed private upload preserves the pending note and still pulls remote notes', async () => {
  const { storage, sdk } = fixture();
  const config = require('../dist/core/baas-config.js');
  const previousBinding = config.testBaasBinding;
  const previousWx = global.wx;
  const remote = {
    id: 'remote-note', title: 'Remote record', source: 'mini',
    createdAt: 1, updatedAt: 1, originals: [],
    blocks: [block('text', { text: 'Remote content' }, 'remote-block')],
  };
  Object.assign(sdk, {
    Query: class { compare() {} },
    TableObject: class {
      setQuery() { return this; }
      orderBy() { return this; }
      limit() { return this; }
      offset() { return this; }
      async find() {
        return { data: { objects: [{
          created_by: 11,
          read_perm: ['user:11'], write_perm: ['user:11'],
          operation_id: 'remote-op', entity_id: remote.id,
          kind: 'note', action: 'put', body: JSON.stringify(remote),
        }] } };
      }
    },
  });
  config.testBaasBinding = () => ({ sdk, config: cfg });
  global.wx = { getStorageSync: storage.read, setStorageSync: storage.write };
  try {
    const { initializeBaas } = require('../dist/core/baas-app.js');
    const service = initializeBaas();
    await service.ready;
    const session = await service.manager.wechat();
    const local = {
      ...remote, id: 'local-note',
      blocks: [block('image', { src: 'wxfile://local-private.png' }, 'local-block')],
    };
    service.queue.commit(session, { ...empty, notes: [local] }, [{
      operationId: 'local-upload-op', entityId: local.id,
      kind: 'note', action: 'put', body: local,
    }]);
    await assert.rejects(service.sync(), /私有媒体/);
    const notes = service.queue.load(session).notes;
    assert.deepEqual(notes.find(note => note.id === local.id), local);
    assert.deepEqual(notes.find(note => note.id === remote.id), remote);
    assert.equal(service.queue.pendingCount(session), 1);
  } finally {
    config.testBaasBinding = previousBinding;
    global.wx = previousWx;
  }
});

test('binding invocations use the authenticated SDK session and send no account override', async () => {
  const { storage, sdk } = fixture();
  const config = require('../dist/core/baas-config.js');
  const previousBinding = config.testBaasBinding;
  const previousWx = global.wx;
  const calls = [];
  sdk.invoke = async (...args) => {
    calls.push(args);
    return { code: 0, data: { state: 'waiting_wechat', code: 'fixture_code_123' } };
  };
  config.testBaasBinding = () => ({ sdk, config: { ...cfg, officialBindingFunction: 'cornotes_binding' } });
  global.wx = { getStorageSync: storage.read, setStorageSync: storage.write };
  try {
    const { initializeBaas } = require('../dist/core/baas-app.js');
    const service = initializeBaas();
    await service.ready;
    const session = await service.manager.wechat();
    assert.equal((await service.officialBinding(session, 'start')).code, 'fixture_code_123');
    assert.deepEqual(calls, [['cornotes_binding', { action: 'start' }, true]]);
    await service.manager.logout();
    await assert.rejects(service.officialBinding(session, 'status'), /登录状态已变化/);
    assert.equal(calls.length, 1);
  } finally {
    config.testBaasBinding = previousBinding;
    global.wx = previousWx;
  }
});

test('the sync journal restores an official note with mixed blocks and preserves its origin', () => {
  const id = 'oa-' + '0'.repeat(64);
  const note = {
    id, title: '公众号收录', source: 'official', createdAt: 1, updatedAt: 1,
    originals: ['阅读资料 https://example.com/article'],
    blocks: [
      block('text', { text: '阅读资料' }, 'a'),
      block('link', { url: 'https://example.com/article' }, 'b'),
    ],
  };
  const membership = { groupId: 'cornotes-default-inspiration', noteId: id, blockId: 'a' };
  const ops = [
    { operationId: 'official-note-op', entityId: id, kind: 'note', action: 'put', body: note },
    { operationId: 'official-member-op', entityId: JSON.stringify([membership.groupId,id,'a']), kind: 'membership', action: 'put', body: membership },
  ];
  const notebook = replayNotebook(empty, ops, []);
  assert.deepEqual(notebook.notes, [note]);
  assert.deepEqual(notebook.memberships, [membership]);
  const edited = { ...notebook, notes: [{ ...note, title: '修改标题' }] };
  assert.equal(notebookChanges(notebook, edited)[0].body.source, 'official');
  const legacy = { ...note, id: 'official-123' };
  assert.deepEqual(notebookChanges(empty, { ...empty, notes: [legacy] }), []);
});

test('switching sync tables retains existing records and rejects conflicting operation replays', () => {
  const { combineSyncHistory } = require('../dist/core/baas-notebook.js');
  const make = (id, title) => ({
    id, title, source: 'mini', createdAt: 1, updatedAt: 1, originals: [],
    blocks: [block('text', { text: title }, 'block')],
  });
  const write = (operationId, note) => ({ operationId, entityId: note.id, kind: 'note', action: 'put', body: note });
  const oldRecord = write('old-initial', make('old-stable', '保留旧记录'));
  const shared = write('original-operation', make('changed', '原有标题'));
  const edited = write('new-operation', make('changed', '新设备编辑后的标题'));
  const history = combineSyncHistory([oldRecord, shared], [shared, edited]);
  assert.equal(history.length, 3);
  const restored = replayNotebook(empty, history, []);
  assert.deepEqual(restored.notes.map(note => note.title), ['保留旧记录', '新设备编辑后的标题']);
  const replayedOldOperation = replayNotebook(empty, combineSyncHistory([shared, edited], [shared]), []);
  assert.equal(replayedOldOperation.notes[0].title, '新设备编辑后的标题');
  assert.throws(() => combineSyncHistory([shared], [{ ...shared, body: edited.body }]), /内容不一致/);
});
