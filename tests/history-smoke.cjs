/* Node.js: node tests/history-smoke.cjs (from repository root). Mock canvas; not browser/device testing. */
const fs=require('node:fs');const source=fs.readFileSync('index.html','utf8');const a=source.indexOf('const BUNDLE=')+13,e=source.indexOf('\n',a);const b=JSON.parse(source.slice(a,e-1));
const cache={};function load(id,from=''){if(id.startsWith('.')){let p=from.split('/').slice(0,-1);for(const q of id.split('/')){if(q==='..')p.pop();else if(q!=='.')p.push(q)}id=p.join('/')}id=id.replace(/\.js$/,'');if(cache[id])return cache[id].exports;let m=cache[id]={exports:{}};new Function('require','module','exports',b.mods[id])(x=>load(x,id),m,m.exports);return m.exports}
const {createColonyScene}=load('core/colony-scene');
const check=(v,msg)=>{if(!v)throw Error(msg)};
const assertInterleaved=(queue,depths,kind,where)=>{
 const faces=queue.filter(x=>x.kind==='face').map(x=>x.depth);
 for(const depth of depths){
  check(queue.some(x=>x.kind===kind&&Math.abs(x.depth-depth)<1e-7),where+' node queued');
  check(faces.some(d=>d<depth-1e-6)&&faces.some(d=>d>depth+1e-6),where+' node must sit between near/far coral faces');
 }
};
let strokes=0;const ctx=new Proxy({stroke:()=>{strokes++},measureText:t=>({width:String(t).length*6})},{get:(o,k)=>k in o?o[k]:(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
const group=n=>[{id:'text',kind:'text',name:'文字',recentWindow:true,items:Array.from({length:n},(_,i)=>({historyRank:i,record:{id:'r'+i,title:'记录'+i},block:{id:'b'+i,type:i%3===0?'image':'text',src:i%3===0?'img'+i:'',text:'记录'+i}}))}];
const results=[];
for(const W of [280,320,375,430])for(const n of [0,1,20,21,100,500]){
 const H=350, g=group(n), sc=createColonyScene(g,W,H,true,null,'text',false);
 sc.draw(ctx,100);let initial=sc.labels().filter(x=>x.type==='content');
 check(initial.length===Math.min(n,20),'initial '+W+'/'+n+': '+initial.length);
 check(initial.every(x=>Number.isFinite(x.depth)&&Number.isFinite(x.perspective)&&x.perspective>=.78&&x.perspective<=1.22),'bounded 3D label projection');
 const depthOrder=sc.depthOrder();check(depthOrder.every((x,i)=>Number.isFinite(x.depth)&&(i===0||depthOrder[i-1].depth<=x.depth+1e-8)),'top depth queue order');
 if(initial.length)assertInterleaved(depthOrder,initial.map(x=>x.depth),'label','top content');
 if(n<=20){check(!sc.hasHistory(),'short history');results.push({W,n});continue;}
 const seen=new Set(initial.map(x=>x.noteId));let maxRows=0, max=sc.historyStatus().maxOffset;
 for(let p=0;p<=max+40;p+=40){sc.historyScroll(p===0?0:40);strokes=0;sc.draw(ctx,100+p);const depthOrder=sc.depthOrder();check(depthOrder.every((x,i)=>Number.isFinite(x.depth)&&(i===0||depthOrder[i-1].depth<=x.depth+1e-8)),'history depth queue order');if(sc.historyStatus().offset>0){check(sc.historyStatus().kind==='continuous-3d-mesh'&&sc.historyStatus().drawnFaces>0,'history mesh');check(strokes===0,'flat history stroke');}const labels=sc.labels().filter(x=>x.type==='content');check(labels.every(x=>Number.isFinite(x.depth)&&Number.isFinite(x.perspective)&&x.perspective>=.78&&x.perspective<=1.22),'bounded history 3D label projection');if(labels.some(x=>x.historyBand===1))assertInterleaved(depthOrder,labels.filter(x=>x.historyBand===1).map(x=>x.depth),'node','history content');maxRows=Math.max(maxRows,sc.historyStatus().drawnRows);for(const v of labels){seen.add(v.noteId);if(v.historyBand===1){check(v.x-v.w/2>=21.99&&v.x+v.w/2<=W-21.99,'bounds');const hit=sc.pick(v.x,Math.min(H-1,Math.max(0,v.y)));if(v.y>=0&&v.y<H)check(hit&&hit.noteId===v.noteId,'pick '+v.noteId);}}}
 check(sc.historyStatus().geometrySource==='shared-crown-growth','shared crown constructor');if(n>=100)check(new Set(sc.historyStatus().growthCounts).size>=3,'nonuniform growth arms');check(seen.size===n,'missing '+W+'/'+n+': '+seen.size);check(maxRows<=9,'virtual rows');check(sc.historyStatus().offset===max,'end bound');
 sc.historyScroll(-max-100);check(sc.historyStatus().offset===0,'start bound');
 sc.historyScroll(Math.min(max,420));sc.rotate(73,0);sc.draw(ctx,900);let old=sc.labels().find(v=>v.historyBand===1&&v.y>0&&v.y<H);check(old,'anchor not visible '+W+'/'+n);
 const st=sc.historyStatus(), sc2=createColonyScene(g,W,H,true,null,'text',false);
 check(sc2.historyRestore({offset:st.offset,anchor:old.noteId,anchorY:old.y,angle:st.angle}),'restore');
 sc2.draw(ctx,901);let restored=sc2.labels().find(v=>v.noteId===old.noteId);check(restored&&Math.abs(restored.y-old.y)<.001,'anchor drift');
 const before=sc2.labels().filter(v=>v.historyBand===1).map(v=>[v.noteId,v.x,v.y,v.w,v.h]);sc2.draw(ctx,902,()=>({width:320,height:180}));const after=sc2.labels().filter(v=>v.historyBand===1).map(v=>[v.noteId,v.x,v.y,v.w,v.h]);check(JSON.stringify(before)===JSON.stringify(after),'media geometry drift');
 results.push({W,n,maxRows,seen:seen.size});
}

console.log(JSON.stringify(results,null,2));

const lensSrc=source.split('/* BEGIN HISTORY LENS */')[1].split('/* END HISTORY LENS */')[0];
const {historyEdgeState}=new Function(lensSrc+';return {historyEdgeState}')();
for(const top of [false,true])for(const bottom of [false,true]){const e=historyEdgeState({top,bottom});check(e.top===top&&e.bottom===bottom,'edge flags');}
check(source.includes("const upperLens=document.createElement('div'),lowerLens=document.createElement('div')"),'single live canvas, DOM surface');
check(!source.includes('function paintHistoryLens'),'no canvas copy/refraction');
check(source.includes('rgba(248,248,245,.43)')&&source.includes('pointer-events:none;z-index:1;'),'translucent noninteractive surface');
check(source.includes('backdrop-filter:blur(8px) saturate(1.55)')&&source.includes('background:rgba(248,248,245,.12)')&&source.includes('background:rgba(255,255,255,.21)')&&source.includes('rgba(255,255,255,.18)'),'low-opacity liquid-glass group controls');check(source.includes('depth:at.depth+0.018')&&source.includes('depth:p.depth+0.018')&&source.includes('depth=point.depth+0.018'),'stable content attachment depth bias');
check(source.includes('paintDepthOrdered(faces,fishPair,positions,images)'),'shared 3D depth renderer');
let edgeState;ctx.canvas={__historyGlassHint:(hint,edges)=>{edgeState=edges}};
const edgeScene=createColonyScene(group(100),375,350,true,null,'text',false);
edgeScene.draw(ctx,100);check(!edgeState.top&&edgeState.bottom,'initial edge');
const edgeMax=edgeScene.historyStatus().maxOffset;edgeScene.historyScroll(edgeMax/2);edgeScene.draw(ctx,101);check(edgeState.top&&edgeState.bottom,'middle edge');
edgeScene.historyScroll(edgeMax);edgeScene.draw(ctx,102);check(edgeState.top&&!edgeState.bottom,'end edge');
console.log('4 translucent edge flags, 3 edge states and static surface checks passed');
