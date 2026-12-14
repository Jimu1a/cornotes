const test=require('node:test');const assert=require('node:assert/strict');
const {colonyGroups}=require('../dist/core/preview-v24');const {seedV8}=require('../dist/core/seed');
test('native Canvas component starts/stops its own frame loop, lands a saved seed once and releases on detach',t=>{
 let now=1000;t.mock.method(Date,'now',()=>now);
 const frames=new Map();let serial=0,draws=0,done=0,definition;
 const ctx={setTransform(){},clearRect(){draws++},beginPath(){},moveTo(){},lineTo(){},arc(){},closePath(){},quadraticCurveTo(){},save(){},restore(){},clip(){},stroke(){},fill(){},fillText(){},drawImage(){}};
 const canvas={width:0,height:0,getContext:()=>ctx,createImage(){return {width:48,height:48,set src(v){this.onload?.()}}},requestAnimationFrame(cb){frames.set(++serial,cb);return serial},cancelAnimationFrame(id){frames.delete(id)}};
 global.Component=d=>definition=d;global.wx={getWindowInfo:()=>({pixelRatio:2})};
 require('../dist/components/colony-home/index.js');
 const data={...definition.data,groups:colonyGroups(seedV8(),null,'image'),focusId:'image',reduced:false,arrival:{groupId:'image',recordId:'v8-r1'}};
 const obj={...definition.methods,data,setData(p){Object.assign(data,p)},triggerEvent(){},createSelectorQuery(){let cb;const q={select(){return q},fields(_options,f){cb=f;return q},boundingClientRect(f){cb=f;return q},exec(){cb({node:canvas,width:390,height:366,left:0,top:132})}};return q}};
 function step(ms){now+=ms;const next=[...frames.values()];frames.clear();next.forEach(cb=>cb());}
 definition.lifetimes.ready.call(obj);assert.equal(data.fallback,false);assert.equal(canvas.width,780);assert.equal(frames.size,1);
 assert.equal(obj.flyTo('image','v8-r1',{x:195,y:400},()=>done++),true);step(560);assert.equal(done,0);step(560);assert.equal(done,1);step(100);assert.equal(done,1);assert(draws>=4);
 definition.pageLifetimes.hide.call(obj);assert.equal(frames.size,0);definition.pageLifetimes.show.call(obj);assert.equal(frames.size,1);
 definition.lifetimes.detached.call(obj);assert.equal(frames.size,0);
});
