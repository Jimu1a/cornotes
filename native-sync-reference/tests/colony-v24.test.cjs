const test = require('node:test');
const assert = require('node:assert/strict');
const {colonyGroups} = require('../dist/core/preview-v24');
const {createColonyScene} = require('../dist/core/colony-v24');
const {seedV8} = require('../dist/core/seed');
function context(){
  const ctx={globalAlpha:1,measureText:s=>({width:s.length*10})};
  for(const name of 'beginPath clearRect clip closePath drawImage fill fillRect fillText lineTo moveTo quadraticCurveTo rect restore save stroke translate arc'.split(' '))ctx[name]=()=>{};
  return ctx;
}
test('V24 keeps a single cover per mixed note and preserves the original blocks and category views',()=>{
  const data=seedV8(), blocks=data.notes.flatMap(n=>n.blocks);
  const image={...blocks.find(b=>b.kind==='image'),src:'wxfile://local-preview'};
  data.notes=[{...data.notes[0],blocks:[blocks.find(b=>b.kind==='text'),image]}];
  const before=JSON.stringify(data);
  const items=tab=>colonyGroups(data,null,tab).flatMap(g=>g.items);
  assert.equal(items('all').length,1);
  assert.equal(items('all')[0].block.src,image.src);
  assert.equal(items('text')[0].block.type,'text');
  assert.equal(items('image')[0].block.id,image.id);
  assert.equal(JSON.stringify(data),before);
});
test('V24 draws a 200-note history, reaches older cards and restores the selected card',()=>{
  const data=seedV8(),block=data.notes.flatMap(n=>n.blocks).find(b=>b.kind==='text');
  data.notes=Array.from({length:200},(_,i)=>({...data.notes[0],id:'n'+i,createdAt:200-i,blocks:[{...block,id:'b'+i,text:'test '+i}]}));
  const groups=colonyGroups(data,null,'all');
  const create=()=>createColonyScene(groups,390,395,false,null,'',false);
  const scene=create(),ctx=context();
  scene.draw(ctx,500);
  assert(scene.hasHistory());
  assert.equal(scene.historyStatus().total,200);
  assert(scene.historyScroll(1000));
  scene.draw(ctx,1000);
  const card=scene.labels().find(v=>v.noteId&&Number(v.noteId.slice(1))>=20);
  assert(card);
  const next=create();
  next.historyRestore({...scene.historyStatus(),anchor:card.noteId,anchorY:card.y});
  next.draw(ctx,1100);
  assert(next.labels().some(v=>v.noteId===card.noteId));
  next.historyScroll(-1e6);
  assert.equal(next.historyStatus().offset,0);
});
