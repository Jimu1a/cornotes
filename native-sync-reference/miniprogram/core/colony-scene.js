/* Native port of the approved prototype's geometry, camera and water motion.
 * No browser globals. Canvas shares geometry and labels, so native compositing
 * cannot paint a branch over an information node. All coordinates are logical px. */
'use strict';
const { marineMesh, motionFor, creatureMotion, isMarineKind } = require('./marine-mesh');
function createColonyScene(groups, W, H, reduced=false, arrival=null, initialFocus='', grow=true){
 const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
 const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
 const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
 const p=(x,y,z)=>({x,y,z});
 const cubic=(a,b,c,d,t)=>{
  const q=1-t;return p(q*q*q*a.x+3*q*q*t*b.x+3*q*t*t*c.x+t*t*t*d.x,
   q*q*q*a.y+3*q*q*t*b.y+3*q*t*t*c.y+t*t*t*d.y,
   q*q*q*a.z+3*q*q*t*b.z+3*q*t*t*c.z+t*t*t*d.z);
 };
 const curve=(a,b,c,d,n=24)=>Array.from({length:n+1},(_,i)=>cubic(a,b,c,d,i/n));
 // V27 — 360-degree cohesive compact coral crown, data-driven groups,
 // exactly TWO group branches departing the tip of a slightly longer shared trunk.
 // No limb is allowed to begin outside its parent surface. All tips point upward.
 const golden=Math.PI*(3-Math.sqrt(5));
 const mag=v=>Math.hypot(v.x,v.y,v.z)||1;
 const normV=v=>p(v.x/mag(v),v.y/mag(v),v.z/mag(v));
 const addV=(a,b,k=1)=>p(a.x+b.x*k,a.y+b.y*k,a.z+b.z*k);
 const sampleAt=(path,t)=>{
  const u=clamp(t,0,1)*(path.length-1),a=Math.floor(u),b=Math.min(path.length-1,a+1);
  return mix(path[a],path[b],u-a);
 };
 const trunkStart=p(0,-.71,0),trunkTop=p(.012,-.13,.014);
 const trunk=curve(trunkStart,p(-.045,-.56,-.018),p(-.060,-.28,.034),trunkTop,38);
 // Two branches connect at the exact trunk TIP. The other group branches
 // grow from within the trunk centerline, not floating away from its surface.
 const groupAngles=[-1.22,1.77,3.87,-2.42,.56]; // radial spread in 3D, denser central projection from front
 const groupRoots=[1,1,.27,.48,.24]; // V29.6: g3/g5 roots visibly LOWER on trunk; top two remain precisely at tip
 const groupAngle=i=>i<groupAngles.length?groupAngles[i]:i*golden-.45;
 const groupRootT=i=>i<groupRoots.length?groupRoots[i]:.52+.11*(i%4);
 // Counts produce visibly distinct branch lengths, but remain bounded.
 // Every increase adds length monotonically, maintaining a compact crown.
 const groupReach=count=>.54+.35*(1-Math.exp(-count/4.7));
 const groupRise=count=>.35+.23*(1-Math.exp(-count/5.8));
 const worldGroups=groups.map((group,i)=>{
  const items=group.items.slice().reverse(),count=items.length,empty=!count;
  const trunkT=groupRootT(i),theta=groupAngle(i);
  const anchor=sampleAt(trunk,trunkT); // physically shares the trunk centerline
  const outward=p(Math.cos(theta),0,Math.sin(theta));
  const sideways=p(-outward.z,0,outward.x);
  // Lower-left and lower-right group shoots travel up and inward through the crown.
   // Their attachment heights change independently of their tips, visibly placing
   // TWO branches lower on the main trunk while filling the open middle.
   const lowerSide=(i===2||i===4);
   const reach=groupReach(count)*(lowerSide?.80:.96);
   const rise=groupRise(count)+(lowerSide?.15:0);
  // Asymmetric, restrained curvature: begins vertically, opens gradually,
  // then turns upward again. Avoid a radial fan, grass, or twisting S paths.
  const tilt=[-.04,.045,.015,-.025,.035][i%5];
  const tip=p(anchor.x+outward.x*reach*.90+sideways.x*tilt,
    anchor.y+rise+(i%3)*.027,
    anchor.z+outward.z*reach*.90+sideways.z*tilt);
  const archSide=[.05,-.025,.038,-.042,.035][i%5];
  const ctl1=p(anchor.x-outward.x*reach*.045+sideways.x*archSide*.55,anchor.y+.22,
    anchor.z-outward.z*reach*.045+sideways.z*archSide*.55);
  const ctl2=p(tip.x+outward.x*.160-sideways.x*archSide*.6,tip.y-.22,
    tip.z+outward.z*.160-sideways.z*archSide*.6);
  const full=curve(anchor,ctl1,ctl2,tip,48);
  // Empty groups still produce a short fully connected bud.
  const main=empty?full.slice(0,Math.ceil(full.length*.90)):full;
  const branches=[{path:main,width:empty?7.88:8.80,delay:i*.029+.02,group:group.id,
    structural:true,role:'group',attachment:{parent:'trunk',t:trunkT}}];
  const nodes=[],levels=[],terminalForklets=[];
  for(const [j,item] of items.entries()){
   // Dense groups continue branching on the secondary twigs instead of
   // stacking numerous sticks along one side of a main tube.
   const parentIndex=j<5?0:1+Math.floor((j-5)/2);
   const safeIndex=Math.min(parentIndex,branches.length-1),parent=branches[safeIndex].path;
   const depth=safeIndex===0?0:(levels[safeIndex-1]||0)+1;
   const swayCluster=safeIndex===0?Math.floor(j/2):(branches[safeIndex].swayCluster??0);
   const t=safeIndex===0?.335+.142*(j%5):.43+.13*((j+i)%3);
   const base=sampleAt(parent,t);
   const phi=theta+[-1.12,1.08,-.38,.52,1.62][j%5]+Math.floor(j/5)*.33;
   const inward=(j%4===1||j%4===3)?.28:0;
   const drift=normV(p(.66*Math.cos(phi)+.24*outward.x-inward*Math.sign(base.x),
     0,.66*Math.sin(phi)+.24*outward.z-inward*.50*Math.sign(base.z)));
   // Longer, more graceful content branches; length varies without adding decoration.
   // Richer groups form an airy crown, not a tangle of short thorn-like stubs.
   // V29.7: twig ends grow more upward and less radially outward.
   // Keep one content block = one branch and preserve the existing hierarchy.
   const lateral=(.257+.088*((j*3+i)%4)/3)/(1+depth*.22);
   const vertical=(.258+.093*((j+i)%3)/2)/(1+depth*.12);
   const tip=p(base.x+drift.x*lateral,base.y+vertical,base.z+drift.z*lateral);
   const pre=sampleAt(parent,Math.max(.01,t-.035)),post=sampleAt(parent,Math.min(.99,t+.035));
   const tangent=normV(p(post.x-pre.x,post.y-pre.y,post.z-pre.z));
   const ctrlA=p(base.x-drift.x*.017+tangent.x*.025,base.y+.130,base.z-drift.z*.017+tangent.z*.025);
   const ctrlB=p(tip.x+drift.x*.031,tip.y-.110,tip.z+drift.z*.031);
   const twig=curve(base,ctrlA,ctrlB,tip,28);
   const recent=!!(arrival&&arrival.groupId===group.id&&item.record.id===arrival.recordId);
   const twigBranch={path:twig,width:Math.max(4.88,5.98-.27*depth),delay:i*.027+.14+j*.012,group:group.id,swayCluster,swayMember:j%2,
    recordId:item.record.id,blockId:item.block.id,isArrival:recent,bloomAt:recent?Infinity:null,role:'content',
    attachment:{parent:safeIndex,t}};
   branches.push(twigBranch);
   levels.push(depth);
   nodes.push({...item,at:tip,branchRef:twigBranch,index:j,isArrival:recent});
   // Natural tip split within this one record-derived growth unit.
   if(j%3===0){
    const forkBase=sampleAt(twig,.58);
    const sideDir=p(-drift.z,0,drift.x);
    const twist=((i+j)%3===0?-1:1);
    const forkTip=p(forkBase.x+sideDir.x*twist*.091+drift.x*.031,
      forkBase.y+.198,forkBase.z+sideDir.z*twist*.091+drift.z*.031);
    const forkPath=curve(forkBase,
      p(forkBase.x+sideDir.x*twist*.03,forkBase.y+.033,forkBase.z+sideDir.z*twist*.03),
      p(forkTip.x+sideDir.x*twist*.018,forkTip.y-.065,forkTip.z+sideDir.z*twist*.018),forkTip,18);
    terminalForklets.push({path:forkPath,width:4.25,delay:i*.027+.19+j*.012,swayCluster,swayMember:j%2,
      group:group.id,recordId:item.record.id,blockId:item.block.id,
      isArrival:recent,bloomAt:recent?Infinity:null,role:'terminal-forklet',
      attachment:{parent:1+j,t:.58}}); // Match the actual fork base exactly; prevents fake Z drift at joints
   }
  }
  branches.push(...terminalForklets);
  // Lift markers above/outside their group canopy (no new floating UI layers).
  const actualTip=main.at(-1);
  const markerAt=p(actualTip.x+outward.x*.155,actualTip.y+.150,actualTip.z+outward.z*.155);
  return {group,tip:main.at(-1),markerAt,anchor,branches,nodes,index:i,
    measuredLength:Math.round([...main].slice(1).reduce((sum,pt,k)=>{
      const q=main[k];return sum+Math.hypot(pt.x-q.x,pt.y-q.y,pt.z-q.z);
    },0)*1000)/1000,trunkT};
 });
 // An unused notebook has a small living coral, not a bare stump. These two
 // starter twigs are strictly visual: neither has a group, a note or a hit target.
 const starterBranches=worldGroups.length?[]:[{t:.77,side:-1},{t:1,side:1}].map(({t,side},i)=>{
  const root=sampleAt(trunk,t),end=p(root.x+side*.22,root.y+.32,root.z+side*.045);
  return {path:curve(root,p(root.x+side*.035,root.y+.12,root.z),p(end.x+side*.028,end.y-.11,end.z),end,28),width:6.1,delay:.07+i*.05,group:null,role:'starter',attachment:{parent:'trunk',t}};
 });
 const allBranches=[{path:trunk,width:13.55,delay:0,group:null,structural:true,role:'trunk'},...starterBranches,...worldGroups.flatMap(g=>g.branches)];
 // Junction bridge spheroids fill the parent-to-child transition and ensure
 // overlapping geometry (no detached branch stems or open root ends).
 const joins=starterBranches.map(b=>({at:b.path[0],branchRef:b,rad:6.8,role:'root',group:null}));
 for(const g of worldGroups){
  const parentTrunk=allBranches[0];
  joins.push({at:g.anchor,branchRef:g.branches[0],rad:Math.max(parentTrunk.width,g.branches[0].width)*.49,role:'root',group:g.group.id});
  for(const twig of g.branches.slice(1)){
   const parent=g.branches[twig.attachment.parent],root=twig.path[0];
   joins.push({at:root,branchRef:twig,rad:Math.max(parent.width,twig.width)*.52,role:'fork',group:g.group.id});
  }
 }

 let ctx;
 let cam={y:.27,x:-.14,zoom:1.68,cx:0,cy:-.02,cz:0},target={...cam};
 const motion={neutral:null,tx:0,ty:0,x:0,y:0,vx:0,vy:0,sx:0,sy:0};
 const recenter=()=>{motion.neutral=null;motion.tx=motion.ty=motion.sx=motion.sy=0;};
 function tilt(gamma,beta){
  if(reduced||!Number.isFinite(gamma)||!Number.isFinite(beta))return;
  motion.neutral??={x:gamma,y:beta};
  const scale=(value,neutral)=>{const d=((value-neutral+540)%360)-180;return clamp(Math.sign(d)*Math.max(0,Math.abs(d)-1.1)/15,-1.5,1.5);};
  motion.tx=scale(gamma,motion.neutral.x);motion.ty=scale(beta,motion.neutral.y);
 }
 function motionFrame(ms){
  const t=clamp(ms/1000,.001,.04);
  for(const [axis,vel,target] of [['x','vx','tx'],['y','vy','ty']]){
   motion[vel]+=(motion[target]-motion[axis])*85*t;motion[vel]*=Math.exp(-12*t);motion[axis]+=motion[vel]*t;
  }
  motion.sx*=Math.exp(-t*5.8);motion.sy*=Math.exp(-t*5.8);
 }
 let focused='',deformedPaths=new Map(),last=0,started=0,markerLocations=new Map(),positions=[],bloomStart=null;
 const groupOffsets=new Map(),focusOffsets=new Map();
 const labelWidth = g => Math.min(112,Math.max(54,30+Array.from(g.group.name).reduce((n,c)=>n+(/^[\x00-\x7f]$/.test(c)?6:10),0)));
 const previewInfo=(node,g)=>{
  const b=node.block, r=node.record, title=(b.type==='link'?String(b.title||'').trim():'')||String(r.title||'').trim()||String(b.title||'').trim();
  const src=b.type==='image'?b.src:b.type==='video'?b.cover:'';
  const media=b.type==='image'||b.type==='video';
  const full=title||(b.type==='text'?b.text:b.type==='link'?(b.note||b.url):b.type==='video'?(b.note||'视频'):(b.note||'图片'))||'记录';
  const text=Array.from(String(full).replace(/\s+/g,' ')).slice(0,12).join('')+(Array.from(full).length>12?'…':'');
  const r0=Number(b.ratio),ratio=Number.isFinite(r0)&&r0>0?r0:b.type==='video'?16/9:1;
  const w=64*Math.min(1,ratio),h=64*Math.min(1,1/ratio);
  return {id:g.group.id+'/'+r.id+'/'+b.id,groupId:g.group.id,noteId:r.id,blockId:b.id,text,media,video:b.type==='video',src,ratio:b.ratio,
    w:media?w:Math.min(104,Math.max(48,text.length*9+16)),h:media?h:30};
 };
 const markerEntries=worldGroups.map(g=>({g,id:g.group.id,w:labelWidth(g),h:25}));
 const previewEntries=worldGroups.flatMap(g=>{
  // With title-first previews a multi-image note need not display the same
  // title three times. Its three physical twigs remain distinct and intact.
  const seen=new Set(),chosen=[];
  const ordered=[...g.nodes.filter(n=>n.isArrival),...g.nodes.slice().reverse()];
  for(const node of ordered){const key=node.block.type==='image'||node.block.type==='video'?node.block.id:node.record.title?.trim()?node.record.id:node.record.id+'/'+node.block.id;
   if(seen.has(key))continue;seen.add(key);chosen.push(node);if(chosen.length===3)break;}
  return chosen.map(node=>({g,node,...previewInfo(node,g)}));
 });
 function stableOffsets(entries,camera,top=40,radial=0,reserved=[]){
  const placed=reserved.slice(),out=new Map(),candidates=[];
  for(const dx of [-68,-45,-24,0,24,45,68])for(const dy of [-66,-44,-22,0,22,44,66])candidates.push({dx,dy,dist:Math.hypot(dx,dy)});
  candidates.sort((a,b)=>a.dist-b.dist);
  for(const e of entries){
   const at=outwardLabelScreen(e.at,camera,radial),w=e.w,h=e.h;
   let chosen=null,best=Infinity;
   for(const c of candidates){
    const x=clamp(at.x+c.dx,w/2+6,W-w/2-6),y=clamp(at.y+c.dy,top+h/2,H-30-h/2);
    const box={l:x-w/2-4,t:y-h/2-3,r:x+w/2+4,b:y+h/2+3};
    let cost=Math.hypot(x-at.x,y-at.y)*.32;
    for(const p of placed)cost+=Math.max(0,Math.min(box.r,p.r)-Math.max(box.l,p.l))*Math.max(0,Math.min(box.b,p.b)-Math.max(box.t,p.t))*15;
    if(cost<best){chosen={x,y,box};best=cost;}
   }
   if(chosen){out.set(e.id,{dx:chosen.x-at.x,dy:chosen.y-at.y});placed.push(chosen.box);}
  }return out;
 }
 function focus(id){
  const g=worldGroups.find(x=>x.group.id===id);
  focused=g?id:'';
  if(!g){target={y:.27,x:-.14,zoom:1.68,cx:0,cy:-.02,cz:0};return;}
  const a=Math.atan2(g.tip.x,g.tip.z),two=2*Math.PI;
  target={y:a+Math.round((cam.y-a)/two)*two,x:-.15,zoom:1.72,cx:g.tip.x*.23,cy:g.tip.y*.14,cz:g.tip.z*.23};
  if(!focusOffsets.has(id)){
   const e=markerEntries.find(e=>e.id===id),at=outwardLabelScreen(groupMarkerPosition(g),target,8),offset=groupOffsets.get(id)||{dx:0,dy:0};
   const x=clamp(at.x+offset.dx,e.w/2+8,W-e.w/2-8),y=clamp(at.y+offset.dy,40,H-24);
   const reserved=[{l:x-e.w/2-6,r:x+e.w/2+6,t:y-e.h/2-5,b:y+e.h/2+5}];
   focusOffsets.set(id,stableOffsets(previewEntries.filter(e=>e.groupId===id).map(e=>({...e,at:nodePosition(e.node)})),target,70,0,reserved));
  }
 }
 function branchProgress(b,now){
  if(b.isArrival&&arrival&&!reduced)return bloomStart===null?0:clamp((now-bloomStart)/760,0,1);
  if(!grow||reduced)return 1;
  return clamp((now-started-b.delay*630)/720,0,1);
 }
 const FLOW_PERIOD=17.6;
 const waveKeys=[
  [0,0],[.72,-.28],[1.42,-.69],[2.00,-.43],
  [2.85,-1.01],[3.48,-1.10],[4.18,-.83],[4.80,-.97],
  [6.35,-.65],[8.40,-.13],[10.10,.42],[11.75,.88],
  [12.50,1.04],[13.20,.82],[13.85,.92],
  [14.55,.72],[16.25,.25],[17.6,0]
 ];
 function waterAt(seconds){
  // Smooth, closed Hermite interpolation (unlike a sinusoid each part of the
  // flow has a different duration). Overshoots are already specified as keys.
  const t=((seconds%FLOW_PERIOD)+FLOW_PERIOD)%FLOW_PERIOD;
  let index=0;
  while(index<waveKeys.length-2 && t>waveKeys[index+1][0]) index++;
  const a=waveKeys[index],b=waveKeys[index+1],dt=b[0]-a[0],u=(t-a[0])/dt;
  const slope=(i)=>{
   if(i===0||i===waveKeys.length-1){
    const m1=(waveKeys[1][1]-waveKeys[0][1])/(waveKeys[1][0]-waveKeys[0][0]);
    const m2=(waveKeys.at(-1)[1]-waveKeys.at(-2)[1])/(waveKeys.at(-1)[0]-waveKeys.at(-2)[0]);
    return (m1+m2)*.5;
   }
   const prev=waveKeys[i-1],current=waveKeys[i],next=waveKeys[i+1];
   const slopeBefore=(current[1]-prev[1])/(current[0]-prev[0]);
   const slopeAfter=(next[1]-current[1])/(next[0]-current[0]);
   if(slopeBefore*slopeAfter<=0)return 0; // physical turning points
   return Math.sign(slopeBefore)*Math.min(Math.abs((slopeBefore+slopeAfter)*.5),2*Math.abs(slopeBefore),2*Math.abs(slopeAfter));
  };
  const m0=slope(index),m1=slope(index+1),u2=u*u,u3=u2*u;
  return (2*u3-3*u2+1)*a[1]+(u3-2*u2+u)*dt*m0+
         (-2*u3+3*u2)*b[1]+(u3-u2)*dt*m1;
 }
 function deformPaths(now){
  const result=new Map();
  const seconds=now*.001;
  const trunkBranch=allBranches[0];
  const trunkDeformed=trunk.map((v,i)=>{
   const u=i/(trunk.length-1);
   if(reduced)return v;
   const flex=Math.pow(u,1.55);
   const bend=.027*flex*waterAt(seconds-.045-.20*u);
   return p(v.x+bend,v.y,v.z); // NO Z component: prevents false rotation
  });
  result.set(trunkBranch,trunkDeformed);
  for(const b of starterBranches){
   const root=sampleAt(trunkDeformed,b.attachment.t),old=b.path[0];
   result.set(b,b.path.map((v,i)=>{const u=i/(b.path.length-1),bend=reduced?0:.063*Math.pow(u,1.6)*waterAt(seconds-.32-.25*u);return p(v.x+root.x-old.x+bend,v.y+root.y-old.y,v.z+root.z-old.z);}));
  }
  worldGroups.forEach((g,groupIndex)=>{
   g.branches.forEach((b,branchIndex)=>{
    const parent=b.attachment.parent==='trunk'?trunkBranch:g.branches[b.attachment.parent];
    const movingParent=result.get(parent)||parent.path;
    const actualRoot=sampleAt(movingParent,b.attachment.t);
    const originalRoot=b.path[0];
    const offset=p(actualRoot.x-originalRoot.x,actualRoot.y-originalRoot.y,actualRoot.z-originalRoot.z);
    const isMain=branchIndex===0;
    const isTerminal=b.role==='terminal-forklet';
    const amplitude=isMain?.077:(isTerminal?.085:.146);
    // Phase delay is time, not a rotating angle. Each twig lags behind its
    // parent, with slightly different natural flexibility.
    // No per-group/per-cluster phase changes: they made the silhouette look
    // as if it were rotating. A single pulse bends all content twigs together.
    // Each twig inherits the moving attachment of its parent; terminal tips lag only slightly.
    const delay=isMain?.26:(isTerminal?.69:.58);
    const bendPath=b.path.map((v,k)=>{
     const u=k/(b.path.length-1);
     if(reduced)return p(v.x+offset.x,v.y+offset.y,v.z+offset.z);
     const flex=Math.pow(u,isMain?1.47:1.68);
     // A progressively delayed response travels from the attached root to tip.
     const water=waterAt(seconds-delay-u*(isMain?.32:.46));
     const bend=amplitude*flex*water + .012*flex*motion.x + .018*flex*motion.sx;
     return p(v.x+offset.x+bend,v.y+offset.y,v.z+offset.z);
    });
    result.set(b,bendPath);
   });
  });
  return result;
 }
 function activeBranchPath(branch){return deformedPaths.get(branch)||branch.path;}
 function groupMarkerPosition(g){
  const moved=activeBranchPath(g.branches[0]).at(-1);
  return p(moved.x+(g.markerAt.x-g.tip.x),moved.y+(g.markerAt.y-g.tip.y),moved.z+(g.markerAt.z-g.tip.z));
 }
 function nodePosition(node){return node.branchRef?activeBranchPath(node.branchRef).at(-1):node.at;}
 function project(pt,camera=cam){
  // True spatial bending is already applied to all branch centerlines and joints.
  // Labels use these same deformed paths; camera does not autorotate.
  const q=p(pt.x-camera.cx,pt.y-camera.cy,pt.z-camera.cz);
  const co=Math.cos(camera.y),si=Math.sin(camera.y);
  const rx=q.x*co-q.z*si,rz=q.x*si+q.z*co;
  const cy=Math.cos(camera.x),sy=Math.sin(camera.x),ry=q.y*cy-rz*sy,z=q.y*sy+rz*cy;
  const area=Math.min(H,325),perspective=3.7/(3.7-z*.58),factor=Math.min(W*.285,area*.303)*camera.zoom*perspective;
  const weight=clamp((pt.y-trunk[0].y)/1.6,0,1.2),depth=clamp(1+pt.z*.14,.8,1.2),scale=Math.min(1,W/350);
  const gx=(motion.x*28*depth+motion.sx*5.5)*weight*scale,gy=(motion.y*20*depth+motion.sy*4)*weight*scale;
  return {x:W*.5-6+rx*factor+gx,y:H-area*.495-ry*factor+gy,depth:z,scale:perspective};
 }
 function outwardLabelScreen(pt,camera,dist=0){
  const at=project(pt,camera);
  if(!dist)return at;
  const dx=at.x-(W*.5-6),dy=at.y-(H-Math.min(H,325)*.495);
  const len=Math.hypot(dx,dy)||1;
  return {...at,x:at.x+dist*dx/len,y:at.y+dist*dy/len};
 }
 const norm=a=>{const n=Math.hypot(a.x,a.y,a.z)||1;return p(a.x/n,a.y/n,a.z/n);};
 const cross=(a,b)=>p(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
 const light=norm(p(-.65,.92,1.2));
 const shades=['#E66E59','#F0715C','#F97762','#FF765B','#FF826D'];
 function tubeFaces(now){
  const faces=[];
  const S=allBranches.length>60?9:allBranches.length>35?12:16;
  const factor=Math.min(W*.285,H*.245)||88;
  for(const b of allBranches){
   // All content branches are also visible in the overview.
   const progress=branchProgress(b,now);
   if(progress<=0)continue;
   const movedPath=activeBranchPath(b);
   const last=Math.max(1,Math.floor((movedPath.length-1)*progress));
   const step=allBranches.length>60?4:2;
   const ids=[];
   for(let i=0;i<=last;i+=step)ids.push(i);
   if(ids.at(-1)!==last)ids.push(last);
   let prev=null;
   const defs=ids.map(i=>({i,pt:movedPath[i],size:1}));
   // Round the exposed root base, so it does not end in a flat rectangular cut.
   if(b.group===null&&b.width>12){
     const root=movedPath[0],next=movedPath[1];
     const direction=norm(p(next.x-root.x,next.y-root.y,next.z-root.z));
     const r=b.width/(factor*2);
     defs.unshift({i:0,pt:p(root.x-direction.x*r*.72,root.y-direction.y*r*.72,root.z-direction.z*r*.72),size:.09});
     defs.splice(1,0,{i:0,pt:p(root.x-direction.x*r*.40,root.y-direction.y*r*.40,root.z-direction.z*r*.40),size:.72});
   }
   // Short rounded hemispherical caps: no flat or squared-off finger tips.
   if(last===movedPath.length-1){
     const end=movedPath[last],before=movedPath[last-1],direction=norm(p(end.x-before.x,end.y-before.y,end.z-before.z));
     const r=b.width/(factor*2)*.88;
     for(const [distance,size] of [[.29,.92],[.58,.67],[.79,.20],[.83,.02]])
      defs.push({i:last,pt:p(end.x+direction.x*r*distance,end.y+direction.y*r*distance,end.z+direction.z*r*distance),size});
   }
   for(let k=0;k<defs.length;k++){
    const {i,pt,size}=defs[k];
    const before=defs[Math.max(0,k-1)].pt,after=defs[Math.min(defs.length-1,k+1)].pt;
    const tangent=norm(p(after.x-before.x,after.y-before.y,after.z-before.z));
    let u=norm(cross(tangent,p(0,0,1)));
    if(Math.abs(u.x)+Math.abs(u.y)+Math.abs(u.z)<.1)u=norm(cross(tangent,p(1,0,0)));
    const v=norm(cross(tangent,u));
    const radius=b.width/(factor*2)*(.99-.11*i/(b.path.length-1))*size;
    const world=[];
    for(let j=0;j<S;j++){
     const angle=j*2*Math.PI/S,co=Math.cos(angle),si=Math.sin(angle);
     world.push(p(pt.x+radius*(co*u.x+si*v.x),pt.y+radius*(co*u.y+si*v.y),pt.z+radius*(co*u.z+si*v.z)));
    }
    const ring={world,proj:world.map(q=>project(q)),pt};
    if(prev){
     for(let j=0;j<S;j++){
      const next=(j+1)%S;
      const xyz=[prev.world[j],ring.world[j],ring.world[next],prev.world[next]];
      const projected=[prev.proj[j],ring.proj[j],ring.proj[next],prev.proj[next]];
      const a=p(xyz[1].x-xyz[0].x,xyz[1].y-xyz[0].y,xyz[1].z-xyz[0].z);
      const c=p(xyz[3].x-xyz[0].x,xyz[3].y-xyz[0].y,xyz[3].z-xyz[0].z);
      const normal=norm(cross(a,c));
      const level=normal.x*light.x+normal.y*light.y+normal.z*light.z;
      const shade=shades[Math.max(0,Math.min(shades.length-1,Math.round(2.2+level*1.6)))];
      const z=projected.reduce((sum,q)=>sum+q.depth,0)/4;
      faces.push({projected,z,shade,dim:focused&&b.group&&b.group!==focused});
     }
    }
    prev=ring;
   }
  }
  // Junction rings form smooth 3D overlap at parent-child roots. No branch
  // starts offset outside the trunk, and all surface pieces share one renderer.
  const segLat=4,segLon=9;
  for(const join of joins){
   if(branchProgress(join.branchRef,now)<=0)continue;
   const base=join.branchRef?activeBranchPath(join.branchRef)[0]:join.at, radius=join.rad/(factor*2)*.89;
   for(let lat=0;lat<segLat;lat++){
    const v0=-Math.PI/2+Math.PI*lat/segLat,v1=-Math.PI/2+Math.PI*(lat+1)/segLat;
    for(let lon=0;lon<segLon;lon++){
     const h0=2*Math.PI*lon/segLon,h1=2*Math.PI*(lon+1)/segLon;
     const point=(v,h)=>p(base.x+radius*Math.cos(v)*Math.cos(h),base.y+radius*Math.sin(v),base.z+radius*Math.cos(v)*Math.sin(h));
     const xyz=[point(v0,h0),point(v1,h0),point(v1,h1),point(v0,h1)];
     const projected=xyz.map(q=>project(q));
     const midpoint=p(xyz.reduce((a,t)=>a+t.x,0)/4,xyz.reduce((a,t)=>a+t.y,0)/4,xyz.reduce((a,t)=>a+t.z,0)/4);
     const normal=norm(p(midpoint.x-base.x,midpoint.y-base.y,midpoint.z-base.z));
     const level=normal.x*light.x+normal.y*light.y+normal.z*light.z;
     const shade=shades[Math.max(0,Math.min(shades.length-1,Math.round(2.2+level*1.6)))];
     faces.push({projected,z:projected.reduce((sum,q)=>sum+q.depth,0)/4,
       shade,dim:focused&&join.group&&join.group!==focused});
    }
   }
  }
  faces.sort((a,b)=>a.z-b.z);
  return faces;
 }
 function paintFaces(faces){
  for(const {projected:q,shade,dim} of faces){
   ctx.globalAlpha=dim?.16:1;
   ctx.beginPath();ctx.moveTo(q[0].x,q[0].y);
   ctx.lineTo(q[1].x,q[1].y);ctx.lineTo(q[2].x,q[2].y);ctx.lineTo(q[3].x,q[3].y);ctx.closePath();
   ctx.fillStyle=shade;ctx.fill();
   
  }
  ctx.globalAlpha=1;
 }
 let homeMarine='clown', fishBounds=[];
 function fish(now,index){
  // V29: two different tiny clownfish, not cloned geometry or synchronous laps.
  // ~35–39 s per lap; each has its own height, body size and stripe pattern.
  const seconds=now*.001;
  const [pace,bob,strokeRate]=motionFor(homeMarine);
  const art=creatureMotion(homeMarine,seconds,index,reduced);
  const angle=(reduced?1.15:(art?.travel??seconds*pace)*(index?.161:.178))+.35+(index?1.30:0)+
    (reduced?0:.018*Math.sin(seconds*.35+index));
  const position=a=>p((index?1.04:1.10)*Math.cos(a),
    -.50+.11*bob*Math.sin(a*1.65+index*.4)+(index?-.065:.025),
    (index?1.02:1.08)*Math.sin(a));
  const centre=position(angle),next=position(angle+.018);
  if(art)centre.y+=art.lift;
  const yaw=art?.yaw||0,x=next.x-centre.x,z=next.z-centre.z;
  const vx=x*Math.cos(yaw)-z*Math.sin(yaw),vz=x*Math.sin(yaw)+z*Math.cos(yaw),l=Math.hypot(vx,vz)||1;
  const forward={x:vx/l,z:vz/l},sideways={x:-vz/l,z:vx/l};
  const projected=project(centre);
  return {centre,forward,sideways,p:projected,depth:projected.depth,index,
    front:projected.depth>0,size:index?.74:.85,art,
    tail:art?.stroke??(reduced?0:Math.sin(now*(homeMarine==='clown'?(index?.0102:.0091):strokeRate)+index*1.7))};
 }
 function renderMarineSurfaces(faces,eye,eyeRadius,eyeColor,contain){
  let x0=eye?eye.x-eyeRadius:Infinity,x1=eye?eye.x+eyeRadius:-Infinity;
  let y0=eye?eye.y-eyeRadius:Infinity,y1=eye?eye.y+eyeRadius:-Infinity;
  for(const face of faces)for(const q of face.pts){x0=Math.min(x0,q.x);x1=Math.max(x1,q.x);y0=Math.min(y0,q.y);y1=Math.max(y1,q.y);}
  const shift=(lo,hi,extent)=>{
   const margin=5,band=Math.min(28,Math.max(1,(extent-2*margin-(hi-lo))/2));
   const start=margin+band,end=extent-margin-band;
   if(lo<start)return margin+band*Math.exp((lo-start)/band)-lo;
   if(hi>end)return extent-margin-band*Math.exp((end-hi)/band)-hi;
   return 0;
  };
  const dx=contain?shift(x0,x1,W):0,dy=contain?shift(y0,y1,H):0;
  const box={x0:Math.max(0,x0+dx),x1:Math.min(W,x1+dx),y0:Math.max(0,y0+dy),y1:Math.min(H,y1+dy)};
  if(box.x1>box.x0&&box.y1>box.y0)fishBounds.push(box);
  faces.sort((a,b)=>a.depth-b.depth);
  for(const surface of faces){const q=surface.pts;ctx.beginPath();ctx.moveTo(q[0].x+dx,q[0].y+dy);
   for(let i=1;i<q.length;i++)ctx.lineTo(q[i].x+dx,q[i].y+dy);ctx.closePath();ctx.fillStyle=surface.color;ctx.fill();}
  if(eye){ctx.beginPath();ctx.arc(eye.x+dx,eye.y+dy,eyeRadius,0,Math.PI*2);ctx.fillStyle=eyeColor;ctx.fill();}
 }
 function drawSelectedMarine(f){
  const mesh=marineMesh(homeMarine,f.tail,f.index,false);
  if(!mesh)return;
  const {pitch=0,roll=0}=f.art||{},cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll);
  const local=(u,v=0,w=0)=>{
   if(f.art){const x=u*cp-v*sp,y=u*sp+v*cp;u=x;v=y*cr-w*sr;w=y*sr+w*cr;}
   return project(p(f.centre.x+f.size*(f.forward.x*u+f.sideways.x*w),f.centre.y+f.size*v,
    f.centre.z+f.size*(f.forward.z*u+f.sideways.z*w)));
  };
  const faces=mesh.faces.map(face=>{const pts=face.pts.map(q=>local(...q));return {pts,color:face.color,depth:pts.reduce((a,q)=>a+q.depth,0)/pts.length};});
  let eye=null;
  if(mesh.eye){const [u,v,w]=mesh.eye,a=local(u,v,w),b=local(u,v,-w);eye=a.depth>b.depth?a:b;}
  const softEye=['shrimp','seahorse','nudibranch'].includes(homeMarine);
  renderMarineSurfaces(faces,eye,eye?Math.max(.5,f.size*eye.scale*(softEye?.87:1.12)):0,softEye?'#705C58':'#48534A',true);
 }
 function drawFish(f){
  if(homeMarine!=='clown'){drawSelectedMarine(f);return;}
  const small=f.index===1;
  const orangeTop=small?'#FFC078':'#FF977B';
  const orangeMid=small?'#F4A44E':'#FF765B';
  const orangeBottom=small?'#D9853B':'#DE6650';
  const finColor=small?'#D9873E':'#EB6F55';
  const finLight=small?'#F4B46A':'#FF8B6C';
  const local=(u,v=0,w=0)=>project(p(
    f.centre.x+f.size*(f.forward.x*u+f.sideways.x*w),
    f.centre.y+f.size*v,
    f.centre.z+f.size*(f.forward.z*u+f.sideways.z*w)));
  const faces=[];
  const face=(xyz,color)=>{const pts=xyz.map(q=>local(...q));faces.push({pts,depth:pts.reduce((a,x)=>a+x.depth,0)/pts.length,color});};
  const rings=16,sides=12,half=small?.099:.116;
  for(let i=0;i<rings;i++){
   const u0=-half+2*half*i/rings,u1=-half+2*half*(i+1)/rings;
   const center=(u0+u1)/2;
   // Big fish: two broad bands. Small fish: three slightly narrower bands.
   const band=small?((center>-.075&&center<-.054)||(center>-.014&&center<.007)||(center>.050&&center<.070)):
     ((center>-.061&&center<-.025)||(center>.034&&center<.067));
   for(let j=0;j<sides;j++){
    const a0=2*Math.PI*j/sides,a1=2*Math.PI*(j+1)/sides;
    const point=(u,a)=>{const c=Math.sqrt(Math.max(.02,1-(u/half)**2));
      return [u,Math.cos(a)*(small?.050:.056)*c,Math.sin(a)*(small?.039:.043)*c];};
    const height=Math.cos((a0+a1)/2);
    const color=band?(height>.25?'#FFFFFF':height<-.46?'#DDECE5':'#F8F8F5'):
       (height>.3?orangeTop:height<-.4?orangeBottom:orangeMid);
    face([point(u0,a0),point(u1,a0),point(u1,a1),point(u0,a1)],color);
   }
  }
  const flap=.017*f.tail;
  if(small){
   // Rounded, short tail and low dorsal fin distinguish the amber juvenile.
   face([[-.094,0,0],[-.151,.034,flap-.008],[-.152,-.036,flap-.008]],finColor);
   face([[-.093,0,.01],[-.15,.031,flap+.012],[-.151,-.032,flap+.012]],finLight);
   face([[-.028,.042,0],[-.002,.069,0],[.032,.033,0]],finColor);
   face([[-.020,-.025,.012],[.005,-.051,.012],[.024,-.029,.003]],finLight);
  } else {
   // Longer forked tail and taller dorsal fin of the coral-orange adult.
   face([[-.114,0,0],[-.182,.052,flap-.012],[-.180,-.051,flap-.012]],finColor);
   face([[-.11,0,.012],[-.177,.049,flap+.012],[-.18,-.050,flap+.012]],finLight);
   face([[-.032,.043,0],[.002,.097,0],[.044,.033,0]],finColor);
   face([[-.035,-.030,.012],[-.006,-.068,.012],[.030,-.030,0]],finLight);
  }
  const left=local(half*.71,.013,.033),right=local(half*.71,.013,-.033),eye=left.depth>right.depth?left:right;
  renderMarineSurfaces(faces,eye,Math.max(.55,.85*f.size*eye.scale),'#1E2422',false);
 }

 // Group floaters follow exactly the same deformed path as their branch.
 // A small eased repulsion resolves projected overlap without layout jumps.
 function labelPositions(images){
  const targets=markerEntries.map(e=>{
   const at=outwardLabelScreen(groupMarkerPosition(e.g),cam,8),f=groupOffsets.get(e.id)||{dx:0,dy:0};
   return {...e,x:clamp(at.x+f.dx,e.w/2+8,W-e.w/2-8),y:clamp(at.y+f.dy,40,H-24)};
  });
  for(let iter=0;iter<7;iter++)for(let i=0;i<targets.length;i++)for(let j=i+1;j<targets.length;j++){
   const a=targets[i],b=targets[j],dx=b.x-a.x,dy=b.y-a.y;
   const ox=(a.w+b.w)*.5+7-Math.abs(dx),oy=(a.h+b.h)*.5+6-Math.abs(dy);
   if(ox<=0||oy<=0)continue;
   if(oy<ox*1.2){const sign=dy===0?(i%2?-1:1):Math.sign(dy);a.y=clamp(a.y-sign*oy*.52,40,H-24);b.y=clamp(b.y+sign*oy*.52,40,H-24);}
   else{const sign=dx===0?(i%2?-1:1):Math.sign(dx);a.x=clamp(a.x-sign*ox*.52,a.w/2+8,W-a.w/2-8);b.x=clamp(b.x+sign*ox*.52,b.w/2+8,W-b.w/2-8);}
  }
  const out=targets.map(e=>{
   const prev=markerLocations.get(e.id),k=reduced?1:.23;
   const x=prev?prev.x+(e.x-prev.x)*k:e.x,y=prev?prev.y+(e.y-prev.y)*k:e.y;
   markerLocations.set(e.id,{x,y});
   return {id:e.id,groupId:e.id,icon:e.g.group.icon,text:e.g.group.name,w:e.w,h:e.h,x,y,type:'group',active:focused===e.id,opacity:focused&&focused!==e.id?.27:1};
  });
  for(const e of previewEntries){
   if(e.groupId!==focused || (e.node.isArrival&&arrival&&!reduced&&bloomStart===null))continue;
   const p=project(nodePosition(e.node)),off=focusOffsets.get(focused)?.get(e.id)||{dx:0,dy:0};
   const img=e.src?images(e.src):null;
   const ratio=e.ratio||(img?.width&&img?.height?img.width/img.height:0);
   const w=e.media&&ratio?64*Math.min(1,ratio):e.w,h=e.media&&ratio?64*Math.min(1,1/ratio):e.h;
   out.push({id:e.id,groupId:e.groupId,noteId:e.noteId,blockId:e.blockId,text:e.text,src:e.src,media:e.media,video:e.video,w,h,
    x:clamp(p.x+off.dx,w/2+5,W-w/2-5),y:clamp(p.y+off.dy,68+h/2,H-30-h/2),type:'content',opacity:e.src&&!img?0:1});
  }
  if(focused)out.push({id:'overview',type:'overview',groupId:'all',text:'全景',w:40,h:31,x:W-37,y:H-20,opacity:1});
  return out;
 }
 function rounded(ctx,x,y,w,h,r){
  r=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);
  ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
 }
 function paintLabel(ctx,e,images){
  const left=e.x-e.w/2,top=e.y-e.h/2,isGroup=e.type==='group';
  if(!e.opacity)return;
  ctx.globalAlpha=e.opacity;
  if(!isGroup&&!e.media){rounded(ctx,left,top,e.w,e.h,12);ctx.fillStyle='#F8F8F5';ctx.fill();}
  if(e.src){
   const img=images(e.src);if(img&&img.width&&img.height){
    const scale=Math.min(e.w/img.width,e.h/img.height),w=img.width*scale,h=img.height*scale;
    ctx.save();rounded(ctx,e.x-w/2,e.y-h/2,w,h,9);ctx.clip();
    ctx.drawImage(img,e.x-w/2,e.y-h/2,w,h);ctx.restore();
   }
  }else{
   if(isGroup){const img=images('/assets/v29/icons/'+e.icon+'.png');if(img&&img.width)ctx.drawImage(img,left+7,e.y-7.5,15,15);else{ctx.beginPath();ctx.arc(left+14.5,e.y,3,0,Math.PI*2);ctx.fillStyle='#FF765B';ctx.fill();}}
   ctx.fillStyle=e.active?'#E36A51':'#516057';ctx.font=(isGroup?'600 9.5px':'500 9px')+' sans-serif';ctx.textBaseline='middle';
   ctx.textAlign=isGroup?'left':'center';
   const text=Array.from(e.text).slice(0,isGroup?8:12).join('')+(isGroup&&Array.from(e.text).length>8?'…':'');
   ctx.fillText(text,isGroup?left+27:e.x,e.y+0.5,e.w-(isGroup?30:10));
  }
  if(e.video){ctx.beginPath();ctx.moveTo(e.x-3,e.y-5);ctx.lineTo(e.x+5,e.y);ctx.lineTo(e.x-3,e.y+5);ctx.closePath();ctx.fillStyle=e.src?'#fff':'#678677';ctx.fill();}
  ctx.globalAlpha=1;
 }
 function draw(context,now,images=()=>null){
  ctx=context;
  // Everything is drawn into one native 2D surface, including the labels.
  // No frame-by-frame setData bridge traffic, shadows, gradients or CSS layers.
  if(!last){last=now;started=now;}
  const dt=Math.max(0,Math.min(40,now-last));last=now;
  if(!reduced)motionFrame(dt);
  deformedPaths=deformPaths(now);
  const k=reduced?1:1-Math.exp(-dt/430);
  for(const key of ['y','x','zoom','cx','cy','cz'])cam[key]+=(target[key]-cam[key])*k;
  ctx.clearRect(0,0,W,H);
  fishBounds=[];
  const faces=tubeFaces(now),fishPair=[fish(now,0),fish(now,1)];
  fishPair.filter(f=>f.depth<0).forEach(drawFish.bind(null));
  paintFaces(faces);fishPair.filter(f=>f.depth>=0).forEach(drawFish.bind(null));
  positions=labelPositions(images);positions.forEach(e=>paintLabel(ctx,e,images));
 }
 function pick(x,y){
  const hit=positions.filter(e=>Math.abs(x-e.x)<=e.w/2+3&&Math.abs(y-e.y)<=e.h/2+3&&e.opacity>.4)
   .sort((a,b)=>Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
  if(hit)return hit;
  if(!worldGroups.length)return null;
  let nearest=null,distance=23;
  for(const g of worldGroups)for(const b of g.branches){
   const pts=activeBranchPath(b).map(p=>project(p));
   for(let j=1;j<pts.length;j++){
    const a=pts[j-1],v=pts[j],dx=v.x-a.x,dy=v.y-a.y,l=dx*dx+dy*dy;
    const t=l?clamp(((x-a.x)*dx+(y-a.y)*dy)/l,0,1):0,dist=Math.hypot(x-a.x-dx*t,y-a.y-dy*t);
    if(dist<distance){nearest={type:'group',groupId:g.group.id};distance=dist;}
   }
  }return nearest;
 }
 function tip(id,recordId){
  const g=worldGroups.find(g=>g.group.id===id);if(!g)return null;
  const newest=g.nodes.find(n=>n.record.id===recordId);
  const point=newest?nodePosition(newest):activeBranchPath(g.branches[0]).at(-1);return project(point);
 }
 function diagnostics(time){
  const paths=deformPaths(time),trunkPath=paths.get(allBranches[0]);
  let maxAttachmentGap=0,maxZChange=0;
  for(const g of worldGroups)for(const b of g.branches){
   const parent=b.attachment.parent==='trunk'?allBranches[0]:g.branches[b.attachment.parent];
   const root=paths.get(b)[0],expected=sampleAt(paths.get(parent),b.attachment.t);
   maxAttachmentGap=Math.max(maxAttachmentGap,Math.hypot(root.x-expected.x,root.y-expected.y,root.z-expected.z));
   paths.get(b).forEach((v,i)=>maxZChange=Math.max(maxZChange,Math.abs(v.z-b.path[i].z)));
  }
  return {camera:{...cam},wave:waterAt(time/1000),root:trunkPath[0],trunkTip:trunkPath.at(-1),maxAttachmentGap,maxZChange,
   starterBranches:starterBranches.map(b=>({root:paths.get(b)[0],anchor:sampleAt(trunkPath,b.attachment.t),tip:paths.get(b).at(-1)})),
   groups:worldGroups.map(g=>({id:g.group.id,content:g.nodes.length,length:g.measuredLength,root:g.trunkT,
    marker:groupMarkerPosition(g),branches:g.branches.map(b=>({role:b.role,tip:paths.get(b).at(-1),rest:b.path.at(-1)}))})),positions:positions.map(e=>({...e}))};
 }
 // Set the offsets once per data/size change, not once per frame.
 deformedPaths=deformPaths(0);
 for(const [id,value] of stableOffsets(markerEntries.map(e=>({...e,at:groupMarkerPosition(e.g)})),cam,34,8))groupOffsets.set(id,value);
 focus(initialFocus);
 if(reduced)cam={...target};
 return {draw,focus,pick,tip,diagnostics,tilt,recenter,
  setHomeMarine(id){if(isMarineKind(id)){homeMarine=id;fishBounds=[];}},
  fishBounds(){return fishBounds.map(b=>({...b}));},
  fishHit(x,y){return fishBounds.some(b=>x>=b.x0-9&&x<=b.x1+9&&y>=b.y0-9&&y<=b.y1+9);},
  surge(x,y){if(!reduced){motion.sx=clamp(x,-1,1);motion.sy=clamp(y,-1,1);}},rotate(dx,dy){target.y+=dx*.0048;target.x=clamp(target.x+dy*.0037,-.55,.48);if(reduced)cam={...target};},bloom(now){bloomStart=now;},labels(){return positions.map(e=>({...e}));}};
}
module.exports={createColonyScene};

