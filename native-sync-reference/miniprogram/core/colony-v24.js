/* Native port of the approved prototype's geometry, camera and water motion.
 * No browser globals. Canvas shares geometry and labels, so native compositing
 * cannot paint a branch over an information node. All coordinates are logical px. */
'use strict';
const {depthStyle,settleAnchors}=require('./anchored-layout');
const {splitForCards}=require('./card-occlusion');
const {readable,readableOverlay}=require('./readable-overlay');
const {coralValue,marineValue}=require('./reef-appearance');
const {marineMesh,motionFor,creatureMotion}=require('./marine-mesh');
function createCrownScene(groups, W, H, reduced=false, arrival=null, initialFocus='', grow=true, historySection=0, historyDock=false){
 const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
 // The original home crown remains intact. For a selected group, distribute
 // only that group's blocks over the arms of ONE crown sharing ONE trunk.
 const actualGroups=groups;
 const recentWindow=groups.some(g=>g.recentWindow);
 const totalPreviews=groups.reduce((n,g)=>n+g.items.length,0);
 const dense=recentWindow&&totalPreviews>12;
 const singleGroup=actualGroups.find(g=>g.id===initialFocus)||null;
 const hash=value=>{let h=2166136261;for(const c of String(value||'')){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};
 // Species differ in silhouette, branch rhythm and material, not just hue.
 // Only selected groups use these profiles; the established overview is unchanged.
 const species={
  image:{arms:6,reach:1.26,rise:.76,main:1.08,twig:1.10,lateral:1.12,vertical:.80,flair:.24,forkEvery:4,trunk:1.04,zoom:1.55,angles:[-.18,3.00,1.30,4.52,.62,3.70],roots:[1,1,.47,.45,.25,.25],lengths:[1,1,.73,.77,.87,.87],heights:[1,1,1.12,1.14,.86,.92],colors:['#D76852','#EA795E','#F38A6D','#FF9878','#FFAA89']},
  video:{arms:3,reach:.64,rise:1.20,main:1.42,twig:1.24,lateral:.65,vertical:1.14,flair:.065,forkEvery:5,trunk:1.28,zoom:1.65,angles:[-.9,1.55,3.55],roots:[1,1,.35],lengths:[.94,.83,1.08],heights:[1.02,1.09,.92],colors:['#628F7D','#76A28E','#8BB49E','#9BC4AD','#ACD2BD']},
  link:{arms:4,reach:1.18,rise:1.04,main:.77,twig:.76,lateral:1.02,vertical:1.02,flair:.30,forkEvery:5,trunk:.85,zoom:1.51,angles:[.18,2.95,4.40,1.72],roots:[1,.79,.34,.50],lengths:[1.08,.90,.70,.80],heights:[.93,.84,1.03,1.05],colors:['#AF8759','#C19A68','#D0AD7C','#DFBE90','#EACDA3']},
  text:{arms:5,reach:1.04,rise:1.08,main:.77,twig:.69,lateral:.97,vertical:1.02,flair:.155,forkEvery:4,trunk:.85,zoom:1.52,angles:[.06,2.52,4.35,1.30,3.54],roots:[.91,1,.47,.29,.69],lengths:[1.02,.92,.72,1.02,.89],heights:[.93,1.03,1.16,.85,.78],colors:['#C77A8D','#D78B9D','#E49DAD','#F0ADBC','#F6BDCA']},
  prompt:{arms:5,reach:.87,rise:.94,main:1.16,twig:1.04,lateral:.70,vertical:.89,flair:.10,forkEvery:1,trunk:1.12,zoom:1.68,angles:[-.95,2.19,3.49,4.75,.65],roots:[1,1,.58,.47,.35],lengths:[.91,.91,.93,.97,.97],heights:[1.04,1.04,.98,1.05,1.05],colors:['#9282AA','#A393BA','#B4A3C9','#C2B3D7','#D3C5E4']},
  inspiration:{arms:4,reach:1.10,rise:1.03,main:1.12,twig:1.00,lateral:1.05,vertical:.94,flair:.34,forkEvery:2,trunk:1.02,zoom:1.57,angles:[-.18,2.20,3.62,5.02],roots:[1,.86,.46,.24],lengths:[1.12,.68,.94,.84],heights:[.75,1.14,1.10,.96],colors:['#D78348','#E39759','#EEAB6C','#F5BD80','#F8CD99']},
  mixed:{arms:5,reach:.97,rise:1.01,main:1.0,twig:1.0,lateral:1,vertical:1,flair:.16,forkEvery:3,trunk:1,zoom:1.62,angles:[-1.22,1.77,3.87,-2.42,.56],roots:[1,1,.27,.48,.24],lengths:[1,.88,.94,.87,1],heights:[1,.96,1.02,1.04,.98],colors:['#D66D61','#E47D72','#EF8D80','#F69C8E','#FAB0A0']}
 };
 Object.assign(species,{
  antler:{...species.link,arms:5,reach:.86,rise:1.26,main:.94,twig:.82,flair:.13,forkEvery:1,zoom:1.54,angles:[-.6,2.1,3.8,5.1,.6],roots:[1,1,.65,.38,.22],lengths:[1,1,.9,.82,.76],heights:[1.1,1,.96,.93,1.14],colors:['#9C7965','#B48F76','#CDA88C','#DFC1A6','#ECD4BD']},
  bush:{...species.image,arms:8,reach:.95,rise:.69,main:1.12,twig:1.22,lateral:1.15,flair:.18,forkEvery:1,zoom:1.73,angles:[-.8,1.6,3.0,4.2,5.1,.5,2.3,3.7],roots:[1,1,.78,.62,.49,.35,.30,.21],lengths:[1,.92,.89,.97,.94,.95,.8,.86],heights:[1.05,1,.95,1.12,1,1.08,1.1,.96],colors:['#B97377','#D28A8D','#E7A2A0','#F4BAB3','#F9CEC6']},
  candelabra:{...species.video,arms:5,reach:.58,rise:1.28,main:1.35,twig:1.12,flair:.02,forkEvery:4,zoom:1.48,angles:[-.1,3.0,1.4,4.7,2.3],roots:[1,1,.73,.47,.29],lengths:[.94,.94,.62,.76,.82],heights:[1,1,1.12,.99,1.06],colors:['#759690','#8AAEA4','#A6C6B9','#BFD9CC','#D5E8DC']}
 });
 const builtIn=singleGroup&&(['image','video','link','text','cornotes-default-prompt','cornotes-default-inspiration'].includes(singleGroup.id));
 const selectedSpecies=singleGroup?coralValue(singleGroup.coralSpecies):'auto';
 let creature=singleGroup?marineValue(singleGroup.marineSpecies):'clown';
 const fishBounds=[];let fishClip=null;
 const speciesKey=singleGroup&&selectedSpecies!=='auto'?selectedSpecies:singleGroup?(singleGroup.id==='cornotes-default-prompt'?'prompt':singleGroup.id==='cornotes-default-inspiration'?'inspiration':(species[singleGroup.kind]?singleGroup.kind:'mixed')):null;
 const variant=singleGroup&&!builtIn?(hash(singleGroup.id)%1001)/1000:0.5;
 const variation=(variant-.5)*2;
 const shape=speciesKey?species[speciesKey]:null;
 const airyText=singleGroup?.id==='text'&&speciesKey==='text';
 if(singleGroup){
  const n=shape.arms,counts=Array(n).fill(0),buckets=Array.from({length:n},()=>[]);
  // Stable arm allocation: adding a block never reassigns older blocks.
  for(const item of singleGroup.items){const a=hash(recentWindow?item.record.id:item.collectionId||item.record.id+'/'+item.block.id)%n;buckets[a].push(item);}
  const represented=singleGroup.items.reduce((sum,v)=>sum+(v.collectionCount||1),0);
  const rest=recentWindow?0:Math.max(0,singleGroup.count-represented);
  for(let i=0;i<n;i++)counts[i]=buckets[i].reduce((sum,v)=>sum+(v.collectionCount||1),0)+Math.floor(rest/n)+(i<rest%n?1:0);
  groups=buckets.map((items,i)=>({...singleGroup,id:'__arm_'+i,sourceId:singleGroup.id,items,count:counts[i]}));
 }
 const realId=g=>g.sourceId||g.id;
 // Full-bleed canvas: retain the previous content width for coral and labels.
 const inset=22, contentW=Math.max(1,W-2*inset);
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
 const trunkStart=p(0,historyDock?-.57:-.71,0),trunkTop=p(.012,-.13,.014);
 const trunk=curve(trunkStart,p(-.045,historyDock?-.47:-.56,-.018),p(-.060,-.28,.034),trunkTop,38);
 // Two branches connect at the exact trunk TIP. The other group branches
 // grow from within the trunk centerline, not floating away from its surface.
 const groupAngles=[-1.22,1.77,3.87,-2.42,.56]; // radial spread in 3D, denser central projection from front
 const groupRoots=[1,1,.27,.48,.24]; // V29.6: g3/g5 roots visibly LOWER on trunk; top two remain precisely at tip
 const groupAngle=i=>shape?shape.angles[i]+variation*(.32+.09*(i%3)):(i<groupAngles.length?groupAngles[i]:i*golden-.45);
 const groupRootT=i=>historySection>0?.16+.74*((i*.381966+historySection*.127)%1):shape?shape.roots[i]:(i<groupRoots.length?groupRoots[i]:.52+.11*(i%4));
 // Counts produce visibly distinct branch lengths, but remain bounded.
 // Every increase adds length monotonically, maintaining a compact crown.
 const groupReach=count=>.54+.35*(1-Math.exp(-count/4.7));
 const groupRise=count=>.35+.23*(1-Math.exp(-count/5.8));
 // Geometry is a representative view, never the source of notebook records.
 // Keep all group roots and real counts; prioritize the latest blocks and the
 // arriving record. Bound dense crowns to roughly 72 content branches total.
 const populated=groups.filter(g=>g.items.length).length;
 const branchLimit=Math.max(1,Math.min(16,Math.floor(72/Math.max(1,populated))));
 function buildGrowthArm(group,i,history=null){
  const count=recentWindow?group.items.length:(group.count??group.items.length),empty=!count;
  const selected=group.items.slice(0,recentWindow?20:singleGroup?16:branchLimit);
  if(arrival&&arrival.groupId===realId(group)&&!selected.some(v=>v.record.id===arrival.recordId)){
   const arriving=group.items.find(v=>v.record.id===arrival.recordId);
   if(arriving)selected[selected.length-1]=arriving;
  }
  const items=selected.reverse();
  const trunkT=history?0:groupRootT(i),theta=history?history.theta:groupAngle(i);
  const anchor=history?history.anchor:sampleAt(trunk,trunkT); // physically shares the trunk centerline
  const outward=p(Math.cos(theta),0,Math.sin(theta));
  const sideways=p(-outward.z,0,outward.x);
  // Lower-left and lower-right group shoots travel up and inward through the crown.
   // Their attachment heights change independently of their tips, visibly placing
   // TWO branches lower on the main trunk while filling the open middle.
   const lowerSide=(i===2||i===4);
   const reach=groupReach(count)*(lowerSide?.80:.96)*(shape?shape.reach*shape.lengths[i]*(1+variation*.08):1)*(history?history.reach:1);
   const rise=(groupRise(count)+(lowerSide?.15:0))*(shape?shape.rise*shape.heights[i]*(1-variation*.06):1)*(history?history.rise:1);
  // Asymmetric, restrained curvature: begins vertically, opens gradually,
  // then turns upward again. Avoid a radial fan, grass, or twisting S paths.
  const tilt=[-.04,.045,.015,-.025,.035][i%5];
  const tip=p(anchor.x+outward.x*reach*.90+sideways.x*tilt,
    anchor.y+rise+(i%3)*.027,
    anchor.z+outward.z*reach*.90+sideways.z*tilt);
  const archSide=[.05,-.025,.038,-.042,.035][i%5];
  const ctl1=p(anchor.x-outward.x*reach*.045+sideways.x*archSide*.55,anchor.y+(shape?rise*.42:.22),
    anchor.z-outward.z*reach*.045+sideways.z*archSide*.55);
  const ctl2=p(tip.x+outward.x*(shape?shape.flair:.160)-sideways.x*archSide*.6,tip.y-(shape?rise*.40:.22),
    tip.z+outward.z*(shape?shape.flair:.160)-sideways.z*archSide*.6);
  const full=curve(anchor,ctl1,ctl2,tip,48);
  // Empty groups still produce a short fully connected bud.
  const main=empty?full.slice(0,Math.ceil(full.length*.90)):full;
  const branches=[{path:main,width:(empty?7.88:8.80)*(shape?shape.main:1),delay:i*.029+.02,group:group.id,
    structural:true,role:'group',attachment:{parent:'trunk',t:trunkT}}];
  const nodes=[],levels=[],terminalForklets=[];
  for(const [j,item] of items.entries()){
   // Dense groups continue branching on the secondary twigs instead of
   // stacking numerous sticks along one side of a main tube.
   const parentIndex=j<5?0:1+Math.floor((j-5)/2);
   const safeIndex=Math.min(parentIndex,branches.length-1),parent=branches[safeIndex].path;
   const depth=safeIndex===0?0:(levels[safeIndex-1]||0)+1;
   const swayCluster=safeIndex===0?Math.floor(j/2):(branches[safeIndex].swayCluster??0);
   const t=history?clamp((safeIndex===0?.335+.142*(j%5):.43+.13*((j+i)%3))+.09*(history.rand(j+13)-.5),.20,.94):safeIndex===0?.335+.142*(j%5):.43+.13*((j+i)%3);
   const base=sampleAt(parent,t);
   const phi=theta+[-1.12,1.08,-.38,.52,1.62][j%5]+Math.floor(j/5)*.33+(history?(history.rand(j+71)-.5)*.92:0);
   const inward=(j%4===1||j%4===3)?.28:0;
   const drift=normV(p(.66*Math.cos(phi)+.24*outward.x-inward*Math.sign(base.x),
     0,.66*Math.sin(phi)+.24*outward.z-inward*.50*Math.sign(base.z)));
   // Longer, more graceful content branches; length varies without adding decoration.
   // Richer groups form an airy crown, not a tangle of short thorn-like stubs.
   // V29.7: twig ends grow more upward and less radially outward.
   // Keep one content block = one branch and preserve the existing hierarchy.
   const lateral=(.257+.088*((j*3+i)%4)/3)/(1+depth*.22)*(shape?shape.lateral:1)*(history?.80+.45*history.rand(j+91):1);
   const vertical=(.258+.093*((j+i)%3)/2)/(1+depth*.12)*(shape?shape.vertical:1)*(history?.76+.54*history.rand(j+131):1);
   const tip=p(base.x+drift.x*lateral,base.y+vertical,base.z+drift.z*lateral);
   const pre=sampleAt(parent,Math.max(.01,t-.035)),post=sampleAt(parent,Math.min(.99,t+.035));
   const tangent=normV(p(post.x-pre.x,post.y-pre.y,post.z-pre.z));
   const ctrlA=p(base.x-drift.x*.017+tangent.x*.025,base.y+(shape?vertical*.42:.130),base.z-drift.z*.017+tangent.z*.025);
   const ctrlB=p(tip.x+drift.x*.031,tip.y-(shape?vertical*.36:.110),tip.z+drift.z*.031);
   const twig=curve(base,ctrlA,ctrlB,tip,28);
   const recent=!!(arrival&&arrival.groupId===realId(group)&&item.record.id===arrival.recordId);
   const twigBranch={path:twig,width:Math.max(4.88,5.98-.27*depth)*(shape?shape.twig:1)*(history?.90+.20*history.rand(j+171):1),delay:i*.027+.14+j*.012,group:group.id,swayCluster,swayMember:j%2,
    recordId:item.record.id,blockId:item.block.id,isArrival:recent,bloomAt:recent?Infinity:null,role:'content',
    attachment:{parent:safeIndex,t}};
   branches.push(twigBranch);
   levels.push(depth);
   nodes.push({...item,at:tip,branchRef:twigBranch,index:j,isArrival:recent});
   // Natural tip split within this one record-derived growth unit.
   if(history?history.rand(j+211)<.43:j%(shape?shape.forkEvery:3)===0){
    const forkBase=sampleAt(twig,.58);
    const sideDir=p(-drift.z,0,drift.x);
    const twist=((i+j)%3===0?-1:1);
    const forkTip=p(forkBase.x+sideDir.x*twist*.091+drift.x*.031,
      forkBase.y+.198,forkBase.z+sideDir.z*twist*.091+drift.z*.031);
    const forkPath=curve(forkBase,
      p(forkBase.x+sideDir.x*twist*.03,forkBase.y+.033,forkBase.z+sideDir.z*twist*.03),
      p(forkTip.x+sideDir.x*twist*.018,forkTip.y-.065,forkTip.z+sideDir.z*twist*.018),forkTip,18);
    terminalForklets.push({path:forkPath,width:4.25*(shape?shape.twig:1),delay:i*.027+.19+j*.012,swayCluster,swayMember:j%2,
      group:group.id,recordId:item.record.id,blockId:item.block.id,
      isArrival:recent,bloomAt:recent?Infinity:null,role:'terminal-forklet',
      attachment:{parent:1+j,t:.58}}); // Match the actual fork base exactly; prevents fake Z drift at joints
   }
  }
  branches.push(...terminalForklets);
  // Sparse selected crowns still have a recognizable species silhouette.
  // These visual buds are never records and never produce information labels.
  if(shape&&items.length<2){
   const extra=speciesKey==='bush'?2:speciesKey==='antler'?1:speciesKey==='prompt'?2:speciesKey==='text'?1:speciesKey==='inspiration'?(i%2===0?1:0):speciesKey==='image'?(i%2===0?1:0):0;
   for(let k=0;k<extra;k++){
    const t=.52+.19*k,root=sampleAt(main,t),dir=normV(p(sideways.x*(k%2?1:-1)+outward.x*.28,0,sideways.z*(k%2?1:-1)+outward.z*.28));
    const spread=speciesKey==='image'?.19:speciesKey==='inspiration'?.17:.12;
    const rise=speciesKey==='text'?.23:speciesKey==='prompt'?.18:.16;
    const end=p(root.x+dir.x*spread,root.y+rise,root.z+dir.z*spread);
    branches.push({path:curve(root,p(root.x+dir.x*.025,root.y+rise*.35,root.z+dir.z*.025),p(end.x+dir.x*.025,end.y-rise*.35,end.z+dir.z*.025),end,20),width:4.7*shape.twig,delay:i*.027+.17+k*.02,group:group.id,structural:true,role:'species-bud',attachment:{parent:0,t}});
   }
  }
  // Lift markers above/outside their group canopy (no new floating UI layers).
  const actualTip=main.at(-1);
  const markerAt=p(actualTip.x+outward.x*.155,actualTip.y+.150,actualTip.z+outward.z*.155);
  return {group,count,tip:main.at(-1),markerAt,anchor,branches,nodes,index:i,
    measuredLength:Math.round([...main].slice(1).reduce((sum,pt,k)=>{
      const q=main[k];return sum+Math.hypot(pt.x-q.x,pt.y-q.y,pt.z-q.z);
    },0)*1000)/1000,trunkT};
 }
 const worldGroups=groups.map((group,i)=>buildGrowthArm(group,i));
 // An unused notebook has a small living coral, not a bare stump. These two
 // starter twigs are strictly visual: neither has a group, a note or a hit target.
 const starterBranches=worldGroups.length?[]:[{t:.77,side:-1},{t:1,side:1}].map(({t,side},i)=>{
  const root=sampleAt(trunk,t),end=p(root.x+side*.22,root.y+.32,root.z+side*.045);
  return {path:curve(root,p(root.x+side*.035,root.y+.12,root.z),p(end.x+side*.028,end.y-.11,end.z),end,28),width:6.1,delay:.07+i*.05,group:null,role:'starter',attachment:{parent:'trunk',t}};
 });
 const allBranches=[{path:trunk,width:13.55*(shape?shape.trunk:1),delay:0,group:null,structural:true,role:'trunk'},...starterBranches,...worldGroups.flatMap(g=>g.branches)];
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

 const growthParents=new Map();
 for(const b of starterBranches)growthParents.set(b,allBranches[0]);
 for(const g of worldGroups)for(const b of g.branches)growthParents.set(b,b.attachment.parent==='trunk'?allBranches[0]:g.branches[b.attachment.parent]);
 const growthSchedule=new Map();let majorStageEnd=0;
 function scheduleBranch(b){if(growthSchedule.has(b))return growthSchedule.get(b);const parent=growthParents.get(b);const prev=parent?scheduleBranch(parent):null;const duration=b.role==='trunk'?480:b.role==='group'?520:b.role==='terminal-forklet'?260:390;const isMajor=b.role==='trunk'||b.role==='group';const start=Math.max(prev?prev.end:0,isMajor?0:majorStageEnd)+(parent?Math.min(100,Math.max(0,b.delay*100)):0);const result={start,end:start+duration,duration};growthSchedule.set(b,result);return result;}
 for(const b of allBranches)if(b.role==='trunk'||b.role==='group')majorStageEnd=Math.max(majorStageEnd,scheduleBranch(b).end);
 for(const b of allBranches)scheduleBranch(b);
 const arrivalSchedule=new Map();
 function arrivalDelay(b){if(arrivalSchedule.has(b))return arrivalSchedule.get(b);const parent=growthParents.get(b);const delay=parent&&parent.isArrival?arrivalDelay(parent)+(parent.role==='terminal-forklet'?260:520):0;arrivalSchedule.set(b,delay);return delay;}
 let ctx;
 let fishLayer=null,fishLayerUnavailable=false;
 const ringLookup=new Map();
 function ringAngles(n){if(!ringLookup.has(n))ringLookup.set(n,Array.from({length:n},(_,i)=>[Math.cos(i*2*Math.PI/n),Math.sin(i*2*Math.PI/n)]));return ringLookup.get(n);}
 // Cache per-camera trigonometry without mutating the camera object.
 let projectionCamera=null,projectionValues=null;
 const area=Math.min(H,325),baseFactor=Math.min(contentW*.285,area*.303),motionScale=Math.min(1,contentW/350);
 function cameraValues(camera){
  if(projectionCamera===camera&&projectionValues.y===camera.y&&projectionValues.x===camera.x)return projectionValues;
  projectionCamera=camera;return projectionValues={x:camera.x,y:camera.y,co:Math.cos(camera.y),si:Math.sin(camera.y),cy:Math.cos(camera.x),sy:Math.sin(camera.x)};
 }
 let cam={y:.27,x:-.14,zoom:shape?shape.zoom:1.68,cx:0,cy:-.02,cz:0},target={...cam};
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
 let focused='',deformedPaths=new Map(),last=0,started=0,markerLocations=new Map(),positions=[],lastDepthOrder=[],bloomStart=null,dragging=false,dragUntil=0;
 const groupOffsets=new Map(),focusOffsets=new Map(),visibleWords=new Set();
 const labelWidth = g => Math.min(112,Math.max(54,30+Array.from(g.group.name).reduce((n,c)=>n+(/^[\x00-\x7f]$/.test(c)?6:10),0)));
 const previewInfo=(node,g)=>{
  const b=node.block, r=node.record, title=(b.type==='link'?String(b.title||'').trim():'')||String(r.title||'').trim()||String(b.title||'').trim();
  const src=b.type==='image'?b.src:b.type==='video'?b.cover:'';
  const media=b.type==='image'||b.type==='video';
  const full=title||(b.type==='text'?b.text:b.type==='link'?(b.note||b.url):b.type==='video'?(b.note||'视频'):(b.note||'图片'))||'记录';
  const normalized=String(full).replace(/\s+/g,' ').trim()||'记录';
  const previewChars=Array.from(normalized).slice(0,13);
  const text=node.collectionId&&!media?`${node.collectionCount} 项记忆`:media?(previewChars.slice(0,12).join('')+(previewChars.length>12?'…':'')):previewChars.join('');
  const textWidth=Array.from(text).slice(0,12).reduce((n,c)=>n+(/^[\x00-\x7f]$/.test(c)?6:11),0);
  const r0=Number(b.ratio),ratio=Number.isFinite(r0)&&r0>0?r0:b.type==='video'?16/9:1;
  const thumb=dense?38:recentWindow&&totalPreviews>6?48:64;
  const w=thumb*Math.min(1,ratio),h=thumb*Math.min(1,1/ratio);
  return {id:recentWindow?'record/'+r.id:g.group.id+'/'+(node.collectionId||r.id+'/'+b.id),collectionId:node.collectionId||'',collectionCount:node.collectionCount||1,groupId:realId(g.group),noteId:r.id,blockId:b.id,text,media,video:b.type==='video',src,ratio:b.ratio,
    w:airyText&&!media?Math.min(W<350?77:85,Math.max(52,textWidth*.96+14)):recentWindow?(media?Math.max(15,w):Math.min(dense?(W<350?60:76):100,Math.max(42,textWidth+14))):media?w*(singleGroup&&singleGroup.items.length>6?.81:1):Math.min(116,Math.max(48,textWidth+18)),h:airyText&&!media?20:recentWindow?(media?Math.max(15,h):dense?22:26):media?h*(singleGroup&&singleGroup.items.length>6?.81:1):26};
 };
 const markerEntries=(singleGroup||dense||historySection>0?[]:worldGroups).map(g=>({g,id:g.group.id,w:labelWidth(g),h:25}));
 const previewEntries=worldGroups.flatMap(g=>{
  // With title-first previews a multi-image note need not display the same
  // title three times. Its three physical twigs remain distinct and intact.
  const seen=new Set(),chosen=[];
  const ordered=[...g.nodes.filter(n=>n.isArrival),...g.nodes.slice().reverse()];
  for(const node of ordered){const key=recentWindow?node.record.id:singleGroup?(node.collectionId||node.record.id+'/'+node.block.id):node.block.type==='image'||node.block.type==='video'?node.block.id:node.record.title?.trim()?node.record.id:node.record.id+'/'+node.block.id;
   if(seen.has(key))continue;seen.add(key);chosen.push(node);if(chosen.length===(recentWindow?20:singleGroup?16:3))break;}
  return chosen.map(node=>({g,node,...previewInfo(node,g)}));
 });
 function stableOffsets(entries,camera,top=40,radial=0,reserved=[]){
  const placed=reserved.slice(),out=new Map(),candidates=[];
  for(const dx of (airyText?[-84,-60,-38,-20,0,20,38,60,84]:[-68,-45,-24,0,24,45,68]))for(const dy of (airyText?[-84,-60,-42,-26,-12,7,25,42,61]:[-66,-44,-22,0,22,44,66]))candidates.push({dx,dy,dist:Math.hypot(dx,dy)});
  candidates.sort((a,b)=>a.dist-b.dist);
  for(const e of entries){
   const at=airyText?project(e.at,camera):outwardLabelScreen(e.at,camera,e.node&&!e.media?12:radial),w=e.w,h=e.h;
   if(airyText)at.y-=e.h*.5+7;
   let chosen=null,best=Infinity;
   for(const c of candidates){
    const x=clamp(at.x+c.dx,inset+w/2+6,W-inset-w/2-6),y=clamp(at.y+c.dy,top+h/2,H-30-h/2);
    const box={l:x-w/2-4,t:y-h/2-3,r:x+w/2+4,b:y+h/2+3};
    let cost=Math.hypot(x-at.x,y-at.y)*.32;
    for(const p of placed)cost+=Math.max(0,Math.min(box.r,p.r)-Math.max(box.l,p.l))*Math.max(0,Math.min(box.b,p.b)-Math.max(box.t,p.t))*15;
    if(cost<best){chosen={x,y,box};best=cost;}
   }
   if(chosen){out.set(e.id,{dx:chosen.x-at.x,dy:chosen.y-at.y});placed.push(chosen.box);}
  }return out;
 }
 function focus(id){
  dragging=false;dragUntil=0;
  if(singleGroup){
   focused='';target={y:.27,x:-.14,zoom:shape.zoom,cx:0,cy:-.02,cz:0};
   focusOffsets.set(singleGroup.id,stableOffsets(previewEntries.map(e=>({...e,at:nodePosition(e.node)})),target,40,0,[]));
   return;
  }
  const g=worldGroups.find(x=>x.group.id===id);
  focused=g?id:'';
  if(!g){target={y:.27,x:-.14,zoom:1.68,cx:0,cy:-.02,cz:0};if(recentWindow){const reserved=markerEntries.map(e=>{const at=outwardLabelScreen(groupMarkerPosition(e.g),target,8),o=groupOffsets.get(e.id)||{dx:0,dy:0},x=clamp(at.x+o.dx,inset+e.w/2+8,W-inset-e.w/2-8),y=clamp(at.y+o.dy,40,H-39);return {l:x-e.w/2-4,r:x+e.w/2+4,t:y-e.h/2-3,b:y+e.h/2+3};});focusOffsets.set('all',stableOffsets(previewEntries.map(e=>({...e,at:nodePosition(e.node)})),target,40,0,reserved));}return;}
  const a=Math.atan2(g.tip.x,g.tip.z),two=2*Math.PI;
  target={y:a+Math.round((cam.y-a)/two)*two,x:-.15,zoom:1.72,cx:g.tip.x*.23,cy:g.tip.y*.14,cz:g.tip.z*.23};
  if(!focusOffsets.has(id)){
   const e=markerEntries.find(e=>e.id===id),at=outwardLabelScreen(groupMarkerPosition(g),target,8),offset=groupOffsets.get(id)||{dx:0,dy:0};
   const x=clamp(at.x+offset.dx,inset+(e?.w||0)/2+8,W-inset-(e?.w||0)/2-8),y=clamp(at.y+offset.dy,40,H-(recentWindow?39:24));
   const reserved=e?[{l:x-e.w/2-6,r:x+e.w/2+6,t:y-e.h/2-5,b:y+e.h/2+5}]:[];
   focusOffsets.set(id,stableOffsets(previewEntries.filter(e=>e.groupId===id).map(e=>({...e,at:nodePosition(e.node)})),target,70,0,reserved));
  }
 }
 function branchProgress(b,now){
  if(b.isArrival&&arrival&&!reduced)return bloomStart===null?0:clamp((now-bloomStart-arrivalDelay(b))/(b.role==='terminal-forklet'?260:520),0,1);
  if(!grow||reduced)return 1;
  const timing=growthSchedule.get(b);return clamp((now-started-timing.start)/timing.duration,0,1);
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
  const waterCache=new Map();
  function sampleWater(delay){if(!waterCache.has(delay))waterCache.set(delay,waterAt(seconds-delay));return waterCache.get(delay);}
  const trunkBranch=allBranches[0];
  const trunkDeformed=trunk.map((v,i)=>{
   const u=i/(trunk.length-1);
   if(reduced)return v;
   const flex=Math.pow(u,1.55);
   const bend=.027*flex*sampleWater(.045+.20*u);
   return p(v.x+bend,v.y,v.z); // NO Z component: prevents false rotation
  });
  result.set(trunkBranch,trunkDeformed);
  for(const b of starterBranches){
   const root=sampleAt(trunkDeformed,b.attachment.t),old=b.path[0];
   result.set(b,b.path.map((v,i)=>{const u=i/(b.path.length-1),bend=reduced?0:.063*Math.pow(u,1.6)*sampleWater(.32+.25*u);return p(v.x+root.x-old.x+bend,v.y+root.y-old.y,v.z+root.z-old.z);}));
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
     const water=sampleWater(delay+u*(isMain?.32:.46));
     const bend=amplitude*flex*water + .022*flex*motion.x + .018*flex*motion.sx;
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
  const qx=pt.x-camera.cx,qy=pt.y-camera.cy,qz=pt.z-camera.cz;
  const {co,si,cy,sy}=cameraValues(camera);
  const rx=qx*co-qz*si,rz=qx*si+qz*co;
  const ry=qy*cy-rz*sy,z=qy*sy+rz*cy;
  const perspective=3.7/(3.7-z*.58),factor=baseFactor*camera.zoom*perspective;
  const weight=clamp((pt.y-trunk[0].y)/1.6,0,1.2),depth=clamp(1+pt.z*.14,.8,1.2);
  const gx=(motion.x*32*depth+motion.sx*5.5)*weight*motionScale,gy=(motion.y*23*depth+motion.sy*4)*weight*motionScale;
  return {x:W*.5-6+rx*factor+gx,y:H-area*.495-ry*factor+gy,depth:z,scale:perspective};
 }
 function outwardLabelScreen(pt,camera,dist=0){
  const at=project(pt,camera);
  if(!dist)return at;
  const dx=at.x-(W*.5-6),dy=at.y-(H-Math.min(H,325)*.495);
  const len=Math.hypot(dx,dy,32);
  return {...at,x:at.x+dist*dx/len,y:at.y+dist*dy/len};
 }
 const norm=a=>{const n=Math.hypot(a.x,a.y,a.z)||1;return p(a.x/n,a.y/n,a.z/n);};
 const cross=(a,b)=>p(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
 const light=norm(p(-.65,.92,1.2));
 const coralShades=['#E66E59','#F0715C','#F97762','#FF765B','#FF826D'];
 const shades=shape?shape.colors.map(hex=>{
  if(builtIn)return hex;
  // Stable, slight warm/cool and lightness variation for custom groups.
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  return '#'+rgb.map((v,i)=>Math.round(clamp(v+variation*[10,3,-8][i],0,255)).toString(16).padStart(2,'0')).join('');
 }):coralShades;
 const softRGB=shades.map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
 const softSkinRamp=Array.from({length:36},(_,j)=>{
   const f=.64+(3.24-.64)*j/35,left=Math.min(softRGB.length-1,Math.floor(f)),right=Math.min(softRGB.length-1,left+1);
   const t=f-left;return 'rgb('+softRGB[left].map((c,k)=>Math.round(c+(softRGB[right][k]-c)*t)).join(',')+')';
 });
 const surfaceColor=level=>softSkinRamp[Math.round(clamp((level+1)*.5,0,1)*35)];
 function tubeFaces(now,model=null,omitTrunk=false){
  const meshBranches=model?model.branches:omitTrunk?allBranches.slice(1):allBranches,meshJoins=model?model.joins:joins;
  const meshProject=model?model.project:project,meshProgress=model?()=>1:branchProgress,meshPath=model?b=>b.path:activeBranchPath;
  const faces=[];
  const S=model?(meshBranches.length>60?8:meshBranches.length>35?10:meshBranches.length>16?12:16):(meshBranches.length>60?10:meshBranches.length>35?12:16);
  const angles=ringAngles(S);
  const factor=Math.min(contentW*.285,H*.245)||88;
  for(const b of meshBranches){
   // All content branches are also visible in the overview.
   const progress=meshProgress(b,now);
   if(progress<=0)continue;
   const movedPath=meshPath(b);
   const extent=(movedPath.length-1)*progress,last=Math.floor(extent),fraction=extent-last;
   const step=meshBranches.length>60?5:meshBranches.length>35?3:2;
   const ids=[];const attached=!!b.attachment;
   for(let i=0;i<=last;i+=attached&&i<6?1:step)ids.push(i);
   if(ids.at(-1)!==last)ids.push(last);
   let prev=null;const distance=[0];
   if(attached)for(let i=1;i<=last+1&&i<movedPath.length;i++){
    const a=movedPath[i-1],v=movedPath[i];
    distance.push(distance[i-1]+Math.hypot(v.x-a.x,v.y-a.y,v.z-a.z));
   }
   const defs=ids.map(i=>({i,pt:movedPath[i],size:1}));
   if(fraction>1e-6&&last+1<movedPath.length){const a=movedPath[last],next=movedPath[last+1];defs.push({i:extent,pt:p(a.x+(next.x-a.x)*fraction,a.y+(next.y-a.y)*fraction,a.z+(next.z-a.z)*fraction),size:1});}
   // Round the exposed root base, so it does not end in a flat rectangular cut.
   if(b.group===null&&b.width>12&&!b.openRoot){
     const root=movedPath[0],next=movedPath[1];
     const direction=norm(p(next.x-root.x,next.y-root.y,next.z-root.z));
     const r=b.width/(factor*2);
     defs.unshift({i:0,pt:p(root.x-direction.x*r*.72,root.y-direction.y*r*.72,root.z-direction.z*r*.72),size:.09});
     defs.splice(1,0,{i:0,pt:p(root.x-direction.x*r*.40,root.y-direction.y*r*.40,root.z-direction.z*r*.40),size:.72});
   }
   // Short rounded hemispherical caps: no flat or squared-off finger tips.
   if(defs.length>=2&&!b.openTip){
     const end=defs.at(-1).pt,before=defs.at(-2).pt,direction=norm(p(end.x-before.x,end.y-before.y,end.z-before.z));
     const r=b.width/(factor*2)*.88;
     for(const [distance,size] of [[.29,.92],[.58,.67],[.79,.20],[.83,.02]])
      defs.push({i:extent,pt:p(end.x+direction.x*r*distance,end.y+direction.y*r*distance,end.z+direction.z*r*distance),size});
   }
   for(let k=0;k<defs.length;k++){
    const {i,pt,size}=defs[k];
    const before=defs[Math.max(0,k-1)].pt,after=defs[Math.min(defs.length-1,k+1)].pt;
    const tangent=norm(p(after.x-before.x,after.y-before.y,after.z-before.z));
    let u=norm(cross(tangent,p(0,0,1)));
    if(Math.abs(u.x)+Math.abs(u.y)+Math.abs(u.z)<.1)u=norm(cross(tangent,p(1,0,0)));
    const v=norm(cross(tangent,u));
    const r0=b.width/(factor*2);
    const m=Math.floor(i),d0=distance[m]||0,d1=distance[m+1]??d0;
    const r=attached?clamp((d0+(d1-d0)*(i-m))/(r0*2.35),0,1):1;
    const collar=attached?.36+.64*r*r*(3-2*r):1;
    const radius=r0*(.99-.11*i/(b.path.length-1))*size*collar*(b.seamRadius?b.seamRadius(pt):1);
    const world=[];
    for(let j=0;j<S;j++){
     const [co,si]=angles[j];
     world.push(p(pt.x+radius*(co*u.x+si*v.x),pt.y+radius*(co*u.y+si*v.y),pt.z+radius*(co*u.z+si*v.z)));
    }
    const ring={world,proj:world.map(q=>meshProject(q)),pt,blend:b.attachment?.parent==='trunk'&&(model||omitTrunk)?clamp(r*1.65,0,1):1};
    if(prev){
     for(let j=0;j<S;j++){
      const next=(j+1)%S;
      const xyz=[prev.world[j],ring.world[j],ring.world[next],prev.world[next]];
      const projected=[prev.proj[j],ring.proj[j],ring.proj[next],prev.proj[next]];
      const a=p(xyz[1].x-xyz[0].x,xyz[1].y-xyz[0].y,xyz[1].z-xyz[0].z);
      const c=p(xyz[3].x-xyz[0].x,xyz[3].y-xyz[0].y,xyz[3].z-xyz[0].z);
      const normal=norm(cross(a,c));
      const level=normal.x*light.x+normal.y*light.y+normal.z*light.z;
      const shade=surfaceColor(level);
      const z=(projected[0].depth+projected[1].depth+projected[2].depth+projected[3].depth)/4;
      const a0=(prev.blend+ring.blend)*.5;
      const socketAlpha=a0*a0*(3-2*a0);
      if(socketAlpha>.015)faces.push({projected,z,shade,softEdge:!model,socketAlpha,dim:focused&&b.group&&b.group!==focused});
     }
    }
    prev=ring;
   }
  }
  // Junction rings form smooth 3D overlap at parent-child roots. No branch
  // starts offset outside the trunk, and all surface pieces share one renderer.
  const segLat=model?(meshBranches.length>35?3:4):6,segLon=model?(meshBranches.length>35?7:9):12;
  for(const join of meshJoins){
   if((model||omitTrunk)&&join.branchRef?.attachment?.parent==='trunk')continue;
   if(meshProgress(join.branchRef,now)<=0)continue;
   const base=join.branchRef?meshPath(join.branchRef)[0]:join.at;
   // Seat the join inside its parent instead of leaving a little angular shoulder.
   const radius=join.rad/(factor*2)*(model?.83:join.role==='root'?.68:.75);
   for(let lat=0;lat<segLat;lat++){
    const v0=-Math.PI/2+Math.PI*lat/segLat,v1=-Math.PI/2+Math.PI*(lat+1)/segLat;
    for(let lon=0;lon<segLon;lon++){
     const h0=2*Math.PI*lon/segLon,h1=2*Math.PI*(lon+1)/segLon;
     const point=(v,h)=>p(base.x+radius*Math.cos(v)*Math.cos(h),base.y+radius*Math.sin(v),base.z+radius*Math.cos(v)*Math.sin(h));
     const xyz=[point(v0,h0),point(v1,h0),point(v1,h1),point(v0,h1)];
     const projected=xyz.map(q=>meshProject(q));
     const midpoint=p(xyz.reduce((a,t)=>a+t.x,0)/4,xyz.reduce((a,t)=>a+t.y,0)/4,xyz.reduce((a,t)=>a+t.z,0)/4);
     const normal=norm(p(midpoint.x-base.x,midpoint.y-base.y,midpoint.z-base.z));
     const level=normal.x*light.x+normal.y*light.y+normal.z*light.z;
     const shade=surfaceColor(level);
     faces.push({projected,z:projected.reduce((sum,q)=>sum+q.depth,0)/4,
       shade,softEdge:!model,dim:focused&&join.group&&join.group!==focused});
    }
   }
  }
  faces.sort((a,b)=>a.z-b.z);
  return faces;
 }
 function paintFace(face){
  const q=face.projected;
  ctx.globalAlpha=(face.dim?.16:1)*(face.socketAlpha??1);
  ctx.beginPath();ctx.moveTo(q[0].x,q[0].y);
  for(let i=1;i<q.length;i++)ctx.lineTo(q[i].x,q[i].y);ctx.closePath();
  ctx.fillStyle=face.shade;ctx.fill();
  if(face.softEdge&&!face.dim&&(face.socketAlpha??1)>.94){
   ctx.save();ctx.strokeStyle=face.shade;ctx.lineWidth=.4;ctx.lineJoin='round';ctx.stroke();ctx.restore();
  }
  ctx.globalAlpha=1;
 }
 function paintFaces(faces){for(const face of faces)paintFace(face);ctx.globalAlpha=1;}
 function paintDepthOrdered(faces,fishPair,labels,images){
  const queue=[];
  for(const face of splitForCards(faces,labels))queue.push({depth:face.z,rank:0,kind:'face',face});
  for(const f of fishPair)queue.push({depth:f.depth,rank:1,kind:'fish',fish:f});
  for(const label of labels)queue.push({depth:Number.isFinite(label.depth)?label.depth:1e6,rank:2,kind:'label',label});
  queue.sort((a,b)=>a.depth-b.depth||a.rank-b.rank);
  lastDepthOrder=queue.map(({depth,kind})=>({depth,kind}));
  for(const item of queue){
   if(item.kind==='face')paintFace(item.face);
   else if(item.kind==='fish')drawFish(item.fish);
   else paintLabel(ctx,item.label,images);
  }
  ctx.globalAlpha=1;
 }
 function fish(now,index){
  const meta=motionFor(creature),seconds=now*.001,rate=meta[0],bob=meta[1];
  const art=creatureMotion(creature,seconds,index,reduced);
  const angle=(reduced?1.15:art?art.travel*(index?.161:.178):seconds*(index?.161:.178)*rate)+.35+(index?1.30:0);
  const position=a=>p((index?1.04:1.10)*Math.cos(a),-.50+.10*bob*Math.sin(a*1.65+index*.4)+(index?-.065:.025),(index?1.02:1.08)*Math.sin(a));
  const centre=position(angle),next=position(angle+.018);
  if(art)centre.y+=art.lift;
  const yaw=art?.yaw||0, x=next.x-centre.x,z=next.z-centre.z;
  const vx=art?x*Math.cos(yaw)-z*Math.sin(yaw):x,vz=art?x*Math.sin(yaw)+z*Math.cos(yaw):z,l=Math.hypot(vx,vz)||1;
  const projected=project(centre);
  return {centre,forward:{x:vx/l,z:vz/l},sideways:{x:-vz/l,z:vx/l},depth:projected.depth,index,front:projected.depth>0,size:index?.74:.85,art,tail:art?.stroke??(reduced?0:Math.sin(now*meta[2]+index*1.7))};
 }
 function drawFish(f,projection=project,alpha=.72){
  const extent=f.size*(f.unit||1);
  const {pitch=0,roll=0}=f.art||{},cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll);
  const local=(u,v=0,w=0)=>{
   if(f.art){const x=u*cp-v*sp,y=u*sp+v*cp;u=x;v=y*cr-w*sr;w=y*sr+w*cr;}
   return projection(p(f.centre.x+extent*(f.forward.x*u+f.sideways.x*w),f.centre.y+extent*(f.unit?-v:v),f.centre.z+extent*(f.forward.z*u+f.sideways.z*w)));
  };
  const mesh=marineMesh(creature,f.tail,f.index,false);if(!mesh)return;
  const faces=mesh.faces.map(s=>{const pts=s.pts.map(q=>local(...q));return {pts,color:s.color,depth:pts.reduce((a,x)=>a+x.depth,0)/pts.length};});
  let eye=null;
  if(mesh.eye){const [u,v,w]=mesh.eye,a=local(u,v,w),b=local(u,v,-w);eye=a.depth>b.depth?a:b;}
  const softEye=['shrimp','seahorse','nudibranch'].includes(creature);
  const eyeRadius=eye?Math.max(softEye?.46:.55,(softEye?.87:1.12)*f.size*eye.scale):0;
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;if(eye){minX=eye.x-eyeRadius;maxX=eye.x+eyeRadius;minY=eye.y-eyeRadius;maxY=eye.y+eyeRadius;}
  for(const surface of faces)for(const q of surface.pts){
   minX=Math.min(minX,q.x);maxX=Math.max(maxX,q.x);minY=Math.min(minY,q.y);maxY=Math.max(maxY,q.y);
  }
  // Ease the complete silhouette into the visible canvas. The exponential
  // transition has a continuous first derivative at its entry, avoiding a snap.
  // Only translate the fish as a whole; never scale or clip its fins or body.
  function edgeShift(lo,hi,extent){
   const margin=5,band=Math.min(28,Math.max(1,(extent-2*margin-(hi-lo))/2));
   const start=margin+band,end=extent-margin-band;
   if(lo<start)return margin+band*Math.exp((lo-start)/band)-lo;
   if(hi>end)return extent-margin-band*Math.exp((end-hi)/band)-hi;
   return 0;
  }
  const dx=edgeShift(minX,maxX,W),dy=edgeShift(minY,maxY,H);
  const box={x0:Math.max(0,minX+dx),x1:Math.min(W,maxX+dx),
             y0:Math.max(fishClip?.top??0,minY+dy),y1:Math.min(fishClip?.bottom??H,maxY+dy)};
  if(alpha>.18&&box.x1>box.x0&&box.y1>box.y0)fishBounds.push(box);
  faces.sort((a,b)=>a.depth-b.depth);
  function paintFish(target,ox,oy){
   for(const surface of faces){const q=surface.pts;target.beginPath();target.moveTo(q[0].x+ox,q[0].y+oy);
    for(let i=1;i<q.length;i++)target.lineTo(q[i].x+ox,q[i].y+oy);target.closePath();target.fillStyle=surface.color;target.fill();}
   if(eye){target.beginPath();target.arc(eye.x+ox,eye.y+oy,eyeRadius,0,Math.PI*2);target.fillStyle=softEye?'#705C58':'#48534A';target.fill();
   if(eyeRadius>.68){target.beginPath();target.arc(eye.x+ox-eyeRadius*.23,eye.y+oy-eyeRadius*.28,eyeRadius*.29,0,Math.PI*2);target.fillStyle='#FFFFFF';target.fill();}}
  }
  // Composite the original mesh once at 72% opacity, avoiding cumulative opacity
  // from overlapping facets. Reuse a tiny offscreen surface across both fish.
  const leftPx=Math.floor(minX+dx)-2,topPx=Math.floor(minY+dy)-2;
  const w=Math.ceil(maxX+dx)-leftPx+2,h=Math.ceil(maxY+dy)-topPx+2;
  if(!fishLayerUnavailable){
   try{
    const scale=2,side=Math.max(128,w*scale,h*scale);
    if(!fishLayer){
     if(typeof wx!=='undefined'&&typeof wx.createOffscreenCanvas==='function')fishLayer=wx.createOffscreenCanvas({type:'2d',width:side,height:side});
     else if(ctx.canvas&&ctx.canvas.ownerDocument)fishLayer=ctx.canvas.ownerDocument.createElement('canvas');
     else throw Error('offscreen canvas unavailable');
    }
    if(fishLayer.width<side||fishLayer.height<side){fishLayer.width=side;fishLayer.height=side;}
    const layer=fishLayer.getContext('2d');
    layer.setTransform(1,0,0,1,0,0);layer.clearRect(0,0,fishLayer.width,fishLayer.height);
    layer.setTransform(scale,0,0,scale,0,0);layer.globalAlpha=1;
    paintFish(layer,dx-leftPx,dy-topPx);
    ctx.save();
    try{ctx.globalAlpha*=alpha;ctx.drawImage(fishLayer,0,0,w*scale,h*scale,leftPx,topPx,w,h);}
    finally{ctx.restore();}
    return;
   }catch(error){fishLayerUnavailable=true;fishLayer=null;}
  }
  // Older runtimes: preserve the original mesh with reduced per-facet opacity.
  ctx.save();try{ctx.globalAlpha*=alpha*.72;paintFish(ctx,dx,dy);}finally{ctx.restore();}
 }

 // Group floaters follow exactly the same deformed path as their branch.
 // A small eased repulsion resolves projected overlap without layout jumps.
 let labelDt=32;
 function labelPositions(images){
  const out=markerEntries.filter(e=>branchProgress(e.g.branches[0],last)>=1).map(e=>{
   const at=outwardLabelScreen(groupMarkerPosition(e.g),cam,8),f=groupOffsets.get(e.id)||{dx:0,dy:0};
   const style=depthStyle(at.scale,at.depth),perspective=style.scale,w=e.w*perspective,h=e.h*perspective;
   return {id:e.id,groupId:e.id,icon:e.g.group.icon,text:e.g.group.name,w,h,
    x:at.x+f.dx*.26,y:at.y+f.dy*.26,depth:at.depth+0.018,perspective,type:'group',active:focused===e.id,
    opacity:style.opacity*(focused&&focused!==e.id?.27:1)};
  });
  for(const e of previewEntries){
   if((!recentWindow&&!singleGroup&&e.groupId!==focused) || branchProgress(e.node.branchRef,last)<1)continue;
   const p=project(nodePosition(e.node),cam),off=focusOffsets.get(singleGroup?singleGroup.id:focused||(recentWindow?'all':''))?.get(e.id)||{dx:0,dy:0};
   const img=e.src?images(e.src):null;
   const ratio=Number(e.ratio)>0?Number(e.ratio):e.video?16/9:1;
   const size=dense?38:recentWindow&&totalPreviews>6?48:singleGroup&&singleGroup.items.length>6?52:64;
   const style=depthStyle(p.scale,p.depth),perspective=style.scale;
   const baseW=recentWindow?e.w:e.media&&ratio?size*Math.min(1,ratio):e.w;
   const baseH=recentWindow?e.h:e.media&&ratio?size*Math.min(1,1/ratio):e.h;
   const w=baseW*perspective,h=baseH*perspective;
   out.push({id:e.id,collectionId:e.collectionId,collectionCount:e.collectionCount,groupId:e.groupId,noteId:e.noteId,blockId:e.blockId,text:e.text,src:img?.width?e.src:'',media:e.media,video:e.video,w,h,depth:p.depth+0.075,perspective,tipY:p.y,
    x:p.x+off.dx*(airyText?.94:.27),y:p.y-h*.5-6+(airyText?off.dy*.92:Math.min(0,off.dy*.16)),type:'content',airyText,arrival:e.node.isArrival,opacity:style.opacity});
  }
  if(focused)out.push({id:'overview',type:'overview',groupId:'all',text:'全景',w:40,h:31,x:W-inset-37,y:H-20,depth:1e6,perspective:1,opacity:1});
  const placed=settleAnchors(out,{left:inset+5,right:W-inset-5,top:34,bottom:H-30});
  for(const v of placed){if(!airyText&&v.type==='content'&&v.tipY>=34+v.h+5)v.y=Math.min(v.y,v.tipY-v.h*.5-5);}
  return placed;
 }
 function rounded(ctx,x,y,w,h,r){
  r=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);
  ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
 }
 function paintLabel(ctx,e,images){
  const perspective=e.perspective||1,left=e.x-e.w/2,top=e.y-e.h/2;
  if(!e.media||!e.opacity)return;
  ctx.globalAlpha=1;
  rounded(ctx,left,top,e.w,e.h,8*perspective);
  ctx.fillStyle=e.src?'#F8F8F5':'#E6EEE8';ctx.fill();
  ctx.globalAlpha=e.opacity;
  if(e.src){
   const img=images(e.src);if(img&&img.width&&img.height){
    const scale=Math.min(e.w/img.width,e.h/img.height),w=img.width*scale,h=img.height*scale;
    ctx.save();rounded(ctx,e.x-w/2,e.y-h/2,w,h,9*perspective);ctx.clip();
    ctx.drawImage(img,e.x-w/2,e.y-h/2,w,h);ctx.restore();
   }
  }
  if(e.video){ctx.beginPath();ctx.moveTo(e.x-3,e.y-5);ctx.lineTo(e.x+5,e.y);ctx.lineTo(e.x-3,e.y+5);ctx.closePath();ctx.fillStyle=e.src?'#fff':'#678677';ctx.fill();}
  ctx.globalAlpha=1;
 }
 function advance(now){
  // Everything is drawn into one native 2D surface, including the labels.
  // No frame-by-frame setData bridge traffic, shadows, gradients or CSS layers.
  if(!last){last=now;started=now;}
  const dt=Math.max(0,Math.min(80,now-last));last=now;labelDt=Math.max(1,dt);
  // Integrate the spring with small steps even on slower devices.
  if(!reduced){const steps=Math.max(1,Math.ceil(dt/16));for(let i=0;i<steps;i++)motionFrame(dt/steps);}
  deformedPaths=reduced?deformedPaths:deformPaths(now);
  const k=reduced?1:1-Math.exp(-dt/(dragging?90:now<dragUntil?170:430));
  for(const key of ['y','x','zoom','cx','cy','cz'])cam[key]+=(target[key]-cam[key])*k;
 }
 function draw(context,now,images=()=>null,options={}){
  ctx=context;if(options.advance!==false)advance(now);
  if(options.clear!==false)ctx.clearRect(0,0,W,H);
  // The seam uses the same rounded 3D tube surface as the living crown.
  // Overlap its open end with the actual moving root; do not paint flat strokes.
  if(options.above){
   const path=activeBranchPath(allBranches[0]),base=project(path[0]),top=project(path.at(-1)),x=W*.5-6;
   const scale=(Math.min(contentW*.285,H*.245)||88)*cam.zoom,w=allBranches[0].width*cam.zoom;
   const make=q=>p((q.x-x)/scale,(H-q.y)/scale,q.depth||0);
   const screen=q=>({x:x+q.x*scale,y:H-q.y*scale,depth:q.z,scale:1});
   const branches=[];
   const bridge=(from,to)=>{const a=make(from),b=make(to),d=b.y-a.y;branches.push({path:curve(a,p(a.x,a.y+d*.4,a.z),p(b.x,b.y-d*.4,b.z),b,18),width:allBranches[0].width,group:null,openRoot:true,openTip:true});};
   if(options.above)bridge(top,{x,y:-w,depth:0});
   paintFaces(tubeFaces(now,{branches,joins:[],project:screen}));
  }
  if(options.fish!==false){fishBounds.length=0;fishClip=null;}
  const faces=tubeFaces(now,null,options.omitStem===true),fishPair=creature==='none'||options.fish===false?[]:[fish(now,0),fish(now,1)];
  const candidates=labelPositions(images),spatial=candidates.filter(v=>!readable(v));
  paintDepthOrdered(faces,fishPair,spatial,images);
  positions=options.deferReadable?candidates:[...spatial,...readableOverlay(ctx,candidates,W,H,visibleWords,images).hits];
 }
 function pick(x,y,skipReadable=false){
  const hit=positions.filter(e=>(!skipReadable||!readable(e))&&Math.abs(x-e.x)<=e.w/2+3&&Math.abs(y-e.y)<=e.h/2+3&&e.opacity>.4)
   .sort((a,b)=>Number(!!b.legible)-Number(!!a.legible)||Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
  if(hit)return hit;
  if(!worldGroups.length)return null;
  let nearest=null,distance=23;
  for(const g of worldGroups)for(const b of g.branches){
   const progress=branchProgress(b,last);if(progress<=0)continue;const path=activeBranchPath(b);const pts=path.slice(0,Math.max(2,Math.floor((path.length-1)*progress)+1)).map(p=>project(p));
   for(let j=1;j<pts.length;j++){
    const a=pts[j-1],v=pts[j],dx=v.x-a.x,dy=v.y-a.y,l=dx*dx+dy*dy;
    const t=l?clamp(((x-a.x)*dx+(y-a.y)*dy)/l,0,1):0,dist=Math.hypot(x-a.x-dx*t,y-a.y-dy*t);
    if(dist<distance){nearest={type:'group',groupId:realId(g.group)};distance=dist;}
   }
  }return nearest;
 }
 function tip(id,recordId){
  const matching=worldGroups.filter(g=>realId(g.group)===id);const g=matching.find(g=>g.nodes.some(n=>n.record.id===recordId))||matching[0];if(!g)return null;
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
  return {clusterCount:1,species:speciesKey,colors:shades.slice(),activeGroup:singleGroup?singleGroup.id:"all",camera:{...cam},wave:waterAt(time/1000),root:trunkPath[0],trunkTip:trunkPath.at(-1),maxAttachmentGap,maxZChange,
   starterBranches:starterBranches.map(b=>({root:paths.get(b)[0],anchor:sampleAt(trunkPath,b.attachment.t),tip:paths.get(b).at(-1)})),
   groups:worldGroups.map(g=>({id:g.group.id,content:g.count,renderedContent:g.nodes.length,length:g.measuredLength,root:g.trunkT,
    marker:groupMarkerPosition(g),branches:g.branches.map(b=>({role:b.role,width:b.width,tip:paths.get(b).at(-1),rest:b.path.at(-1)}))})),positions:positions.map(e=>({...e}))};
 }
 // Set the offsets once per data/size change, not once per frame.
 deformedPaths=deformPaths(0);
 for(const [id,value] of stableOffsets(markerEntries.map(e=>({...e,at:groupMarkerPosition(e.g)})),cam,34,8))groupOffsets.set(id,value);
 focus(initialFocus);
 if(reduced)cam={...target};
 function extendedHistoryStem(){
  const stem=activeBranchPath(allBranches[0]),projected=stem.map(q=>({...project(q),radiusScale:1}));
  const last=stem.at(-1),prev=stem.at(-4),axis=normV(p(last.x-prev.x,last.y-prev.y,last.z-prev.z));
  const options=allBranches.filter(b=>b.attachment?.parent==='trunk'&&b.attachment.t>=.89&&b.role==='group');
  const smooth=t=>t*t*(3-2*t);
  let arm=null,score=-Infinity;
  for(const candidate of options){
   const path=activeBranchPath(candidate),start=path[0],early=sampleAt(path,.16);
   const v=normV(p(early.x-start.x,early.y-start.y,early.z-start.z));
   const alignment=v.x*axis.x+v.y*axis.y+v.z*axis.z-.16*(1-candidate.attachment.t);
   if(alignment>score){arm=candidate;score=alignment;}
  }
  if(arm){
   const path=activeBranchPath(arm),widthRatio=clamp(arm.width/allBranches[0].width,.34,.86);
   const length=.32;
   for(let j=1;j<=16;j++){
    const t=j/16,pt=sampleAt(path,t*length),ease=smooth(Math.min(1,t/.48));
    const bendOff=(1-ease)*.85;
    const link=p(pt.x+(last.x-path[0].x)*bendOff,pt.y+(last.y-path[0].y)*bendOff,pt.z+(last.z-path[0].z)*bendOff);
    const cap=1-smooth(clamp((t-.53)/.47,0,1));
    projected.push({...project(link),radiusScale:(1+(widthRatio-1)*ease)*cap});
   }
  }else{
   // A selected shape can lack a near-tip daughter. Still finish in a
   // rounded, narrowing bud rather than an exposed square cross section.
   for(let j=1;j<=9;j++){
    const t=j/9;
    projected.push({...project(addV(last,axis,.085*t)),radiusScale:Math.sqrt(Math.max(0,1-t*t))});
   }
  }
  return projected;
 }
 return {draw,advance,cameraYaw:()=>cam.y,restoreYaw(value){cam.y=target.y=value;},focus,pick,tip,diagnostics,historySeamWidth:()=>Math.max(15,Math.min(25,allBranches[0].width*cam.zoom)),historyMeshMetrics:()=>({width:allBranches[0].width,scale:baseFactor*cam.zoom}),historyGrowthArm(group,index,seed){const rand=k=>{const x=Math.sin(seed*17.183+k*91.713)*43758.5453;return x-Math.floor(x);};return buildGrowthArm(group,index%(shape?shape.arms:5),{theta:seed*2.399963+(rand(2)-.5)*.72,anchor:p(0,0,0),reach:.79+.39*rand(3),rise:.81+.43*rand(4),rand});},historyWave:t=>waterAt(t),historyStemPalette:()=>shades,historyStem:extendedHistoryStem,historyFishEnabled:()=>creature!=="none", homeMarine:()=>creature, setHomeMarine(id){if(!singleGroup)creature=marineValue(id);},
  resetFishBounds(){fishBounds.length=0;fishClip=null;},
  setFishClip(top,bottom){fishClip={top,bottom};},
  fishBounds:()=>fishBounds.map(b=>({...b})), fishHit(x,y){return fishBounds.some(b=>x>=b.x0-6&&x<=b.x1+6&&y>=b.y0-6&&y<=b.y1+6);},
  paintDetachedCrownFish(context,now,dy){
   if(creature==='none')return 0;
   ctx=context;let visible=0;
   const move=q=>{const p2=project(q);return {...p2,y:p2.y+dy};};
   for(const i of [0,1]){
    const f=fish(now,i),p2=move(f.centre),edge=Math.min(p2.y,H-p2.y);
    if(edge<=19)continue;
    const fade=clamp((edge-19)/27,0,1);
    drawFish(f,move,.72*fade);
    visible++;
   }
   return visible;
  },
  paintHistoryMesh(context,model,nodes=[],paintNode=null){ctx=context;const faces=splitForCards(tubeFaces(last,model),nodes,model.labelOffset||0),queue=[];for(const face of faces)queue.push({depth:face.z,rank:0,kind:'face',face});for(const f of model.fish||[])queue.push({depth:f.depth,rank:1,kind:'fish',fish:f});if(typeof paintNode==='function')for(const node of nodes)queue.push({depth:Number.isFinite(node.depth)?node.depth:0,rank:2,kind:'node',node});queue.sort((a,b)=>a.depth-b.depth||a.rank-b.rank);lastDepthOrder=queue.map(({depth,kind})=>({depth,kind}));for(const item of queue){if(item.kind==='face')paintFace(item.face);else if(item.kind==='fish')drawFish(item.fish,model.fishProject,item.fish.opacity);else{paintNode(ctx,item.node);ctx.globalAlpha=1;}}ctx.globalAlpha=1;return faces.length;},depthOrder:()=>lastDepthOrder.map(v=>({...v})),growthTimeline(){return allBranches.map(b=>({role:b.role,start:growthSchedule.get(b).start,end:growthSchedule.get(b).end,parent:growthParents.has(b)?allBranches.indexOf(growthParents.get(b)):-1,arrival:b.isArrival?arrivalDelay(b):null}));},tilt,recenter,setDragging(value){dragging=!!value;if(!dragging)dragUntil=last+450;},surge(x,y){if(!reduced){motion.sx=clamp(x,-1,1);motion.sy=clamp(y,-1,1);}},rotate(dx,dy,snap=false){target.y+=dx*.0048;target.x=clamp(target.x+dy*.0037,-.55,.48);if(reduced||snap)cam={...target};},bloom(now){if(bloomStart===null)bloomStart=now;},settleUnstartedArrival(){if(bloomStart===null)bloomStart=-1000000;},labels(){return positions.map(e=>({...e}));}};
}
// V1.2.26: historical branches use the crown's actual growth constructor.
// Old records live in a single world coordinate system, not a stack of crowns.
function createColonyScene(groups,W,H,reduced=false,arrival=null,initialFocus='',grow=true){
 const textCrown=initialFocus==='text'&&groups.some(g=>g.id==='text'&&coralValue(g.coralSpecies)==='auto');
 const limit=textCrown?9:20,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const catalog=groups.flatMap((g,gi)=>g.items.map(item=>({gi,item})));
 const total=catalog.length;
 if(!groups.some(g=>g.recentWindow)||total<=limit){
  return Object.assign(createCrownScene(groups,W,H,reduced,arrival,initialFocus,grow),{
   hasHistory:()=>false,historyScroll:()=>false,historyStatus:()=>({total,offset:0,maxOffset:0,visibleBands:[0],cachedBands:1}),historyRestore:()=>false});
 }
 catalog.sort((a,b)=>(a.item.historyRank??0)-(b.item.historyRank??0)||String(a.item.record.id).localeCompare(String(b.item.record.id)));
 const items=Array.from({length:groups.length},()=>[]);
 for(const v of catalog.slice(0,limit))items[v.gi].push(v.item);
 const crown=createCrownScene(groups.map((g,k)=>({...g,items:items[k],representedCount:items[k].length})),W,H,reduced,arrival,initialFocus,grow,0,true);
 // The entire history is one connected spatial colony. Allocation units are
 // variable-size individual growth arms, NOT repeated rows or miniature crowns.
 // Every arm is built by the exact same buildGrowthArm used by the original top.
 const idMap=new Map(catalog.map((v,k)=>[v.item.record.id,k]));
 const P=(x,y,z)=>({x,y,z}), cx=W*.5-6;
 const seedOf=id=>{let h=2166136261;for(const c of String(id)){h=Math.imul(h^c.charCodeAt(0),16777619);}return h>>>0;};
 const random=(seed,k)=>{const v=Math.sin(seed*.000173+k*91.713)*43758.5453;return v-Math.floor(v);};
 const initialMetrics=crown.historyMeshMetrics(),unitScale=initialMetrics.scale||100,seamH=H-46;
 const visibleWords=new Set();
 const stageLift=15; const stem=y=>{const d=y-seamH,k=Math.min(1,Math.max(0,d/45));return P(1.05*Math.pow(1-Math.min(1,Math.max(0,d/38)),2)+k*(Math.sin(d/173)*15+Math.sin(d/69)*7),y,k*(Math.sin(d/141)*17+Math.sin(d/93)*4));};
 const radialScale=.87, rootSpacing=.56;
 const units=[],rankToUnit=new Map();let cursor=limit,rootY=seamH;
 while(cursor<total){
  const seed=seedOf(catalog[cursor].item.record.id),count=Math.min(total-cursor,4+Math.floor(random(seed,1)*5));
  // Root spacings and arm lengths overlap irregularly, so branches interweave
  // in 360 degrees rather than reading as paired ribs on a central shaft.
  const slice=catalog.slice(cursor,cursor+count);
  const group={...groups[slice[0].gi],recentWindow:true,items:slice.map(v=>v.item),count};
  const arm=crown.historyGrowthArm(group,units.length,units.length+random(seed,2)*.34);
  const high=Math.max(...arm.branches.flatMap(b=>b.path.map(q=>q.y)))*unitScale;
  rootY=units.length?rootY+unitScale*rootSpacing*(.82+.24*random(seed,3)):seamH+high+19;
  const u={index:units.length,first:cursor,count,seed,arm,rootY,min:rootY-high-26,max:rootY+34};
  units.push(u);for(let k=0;k<count;k++)rankToUnit.set(cursor+k,u);cursor+=count;
 }
 const rows=units.length,bottom=Math.max(H+32,rootY+42),maxOffset=bottom-H;
 let offset=0,labels=[],visibleBands=[0],angle=.27,tiltX=0,targetTilt=0,last=0,drawnRows=0,drawnFaces=0,drawnFish=0,drawnUpperFish=0;
 const screen=q=>{const co=Math.cos(angle),si=Math.sin(angle),x=q.x*co-q.z*si,z=q.x*si+q.z*co,scale=3.7/(3.7-z/unitScale*.58);return {x:cx+x*scale+tiltX*.18,y:q.y+z*.10,depth:z,scale};};
 function historyFish(now,top,low,nodes){
  if(!crown.historyFishEnabled())return [];
  // Schools are attached to a depth in the colony, not to the viewport.
  // Fade into the water at each end of the visible slice.
  const list=[],seconds=reduced?0:now*.001;
  const stride=171;
  for(let k=Math.max(0,Math.floor((top-seamH-120)/stride));k<=Math.ceil((low-seamH)/stride);k++){
   const art=creatureMotion(crown.homeMarine(),seconds,k,reduced);
   const phase=(art?art.travel:seconds)*(k%2?.39:.43)+k*2.39;
   const lane=k%2?-1:1;
   const y=seamH+77+k*stride+Math.sin(phase*.75)*13-(art?.lift||0)*unitScale;
   if(y>bottom-14)continue;
   const centre=P(lane*unitScale*.65+Math.cos(phase)*unitScale*.34,y,Math.sin(phase)*unitScale*.43);
   const p2=P(centre.x,centre.y,centre.z),screenP=screen(p2);
   const shore=Math.min(screenP.y-top,low-screenP.y);
   if(shore<14)continue;
   const x=-.34*Math.sin(phase),z=.43*Math.cos(phase),yaw=art?.yaw||0;
   const vx=art?x*Math.cos(yaw)-z*Math.sin(yaw):x,vz=art?x*Math.sin(yaw)+z*Math.cos(yaw):z,len=Math.hypot(vx,vz)||1;
   const depth=nodes.reduce((d,n)=>Math.abs(n.x-screenP.x)<n.w/2+27&&Math.abs(n.y-screenP.y)<n.h/2+26?Math.min(d,n.depth-.02):d,screenP.depth);
   list.push({centre,forward:{x:vx/len,z:vz/len},sideways:{x:-vz/len,z:vx/len},depth,index:k%2,unit:unitScale,size:k%2?.50:.59,art,tail:art?.stroke??(reduced?0:Math.sin(seconds*4.8+k*1.7)),opacity:.61*clamp((shore-14)/27,0,1)});
  }
  return list;
 }
  function paintStemSkin(ctx,points,baseY,metrics){
  const n=points.length;
  if(n<2)return;
  // Filter in visible pixels, not in vertex count (crown and history sample
  // differently). The shoulder then eases into a single, steady curve.
  const sorted=points.slice().sort((a,b)=>a.y-b.y);
  const xAt=y=>{
   if(y<=sorted[0].y)return sorted[0].x;if(y>=sorted[n-1].y)return sorted[n-1].x;
   let a=0,b=n-1;
   while(b-a>1){const m=(a+b)>>1;if(sorted[m].y>y)b=m;else a=m;}
   const l=sorted[a],r=sorted[b],t=(y-l.y)/(r.y-l.y||1);
   return l.x+(r.x-l.x)*t;
  };
  const path=sorted.map(p=>{
   const y=p.y, focus=Math.exp(-Math.pow((y-baseY)/76,2));
   const smooth=(xAt(y-31)+xAt(y+31))*.15+(xAt(y-14)+xAt(y+14))*.24+p.x*.22;
   return {...P(p.x+(smooth-p.x)*(.32+.46*focus),y,p.z),radiusScale:p.radiusScale??1};
  });
  const factor=Math.min((W-44)*.285,H*.245)||88;
  const r0=metrics.width*(metrics.scale||unitScale)/factor*.466;
  const rings=path.map((q,i)=>{
   const a=path[Math.max(0,i-1)],b=path[Math.min(n-1,i+1)],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
   const swelling=.98+.026*Math.tanh((q.y-baseY-11)/66)+.017*Math.sin((q.y-baseY)/32);
   const w=r0*swelling*q.radiusScale;return {x:q.x,y:q.y-offset,nx:dy/len*w,ny:-dx/len*w};
  });
  const coords=k=>rings.map(p=>({x:p.x+p.nx*k,y:p.y+p.ny*k}));
  function smoothLine(pts){
   for(let i=1;i<pts.length-1;i++){
    const q=pts[i],w=pts[i+1];ctx.quadraticCurveTo(q.x,q.y,(q.x+w.x)*.5,(q.y+w.y)*.5);
   }
   const end=pts.at(-1);ctx.lineTo(end.x,end.y);
  }
  function fill(a,b,color){
   const l=coords(a),r=coords(b).reverse();ctx.beginPath();ctx.moveTo(l[0].x,l[0].y);
   smoothLine(l);ctx.lineTo(r[0].x,r[0].y);smoothLine(r);ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  const palette=crown.historyStemPalette();
  const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
  const mid=hex(palette[1]),warm=hex(palette[3]),shade=hex(palette[0]);
  const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
  const colorAt=k=>{
   const brightness=Math.max(0,1-Math.pow((k+.22)/1.18,2));
   const c=mix(mix(mid,shade,.13*Math.max(0,k)),warm,.68*brightness);
   return 'rgb('+c.join(',')+')';
  };
  ctx.save();
  fill(-1,1,colorAt(.82));
  const bands=26;
  for(let i=0;i<bands;i++){
   const a=-1+2*i/bands,b=-1+2*(i+1)/bands;
   fill(Math.max(-1,a-.021),Math.min(1,b+.022),colorAt((a+b)*.5));
  }
  ctx.restore();
 }
 function paintSharedStem(ctx,metrics){
  const scale=metrics.scale||unitScale;
  const contour=crown.historyStem().map(v=>({x:v.x,y:v.y+stageLift,z:v.depth*unitScale,radiusScale:v.radiusScale}));
  const from=contour[0],back=contour[1];
  const joinY=Math.max(seamH+24,from.y+23);
  const hist=y=>{const f=screen(stem(y));return P(f.x,f.y,f.depth);};
  const toward=hist(joinY),following=hist(joinY+10);
  const high=Math.max(joinY,offset+H+33), low=Math.max(joinY,offset-42);
  const count=Math.max(2,Math.ceil((Math.min(bottom,high)-low)/7));
  const tail=Array.from({length:count+1},(_,j)=>hist(low+j*(Math.min(bottom,high)-low)/count));
  if(offset<joinY+40){
   // One C1 centerline: the upper endpoint follows the actual crown root
   // tangent and the lower endpoint follows the same history stem as branches.
   const span=Math.max(12,toward.y-from.y), vec=(a,b)=>{const dx=a.x-b.x,dy=a.y-b.y,dz=a.z-b.z,l=Math.hypot(dx,dy,dz)||1;return P(dx/l,dy/l,dz/l);};
   const u=vec(from,back),v=vec(following,toward);
   const p1=P(from.x+u.x*span*.40,from.y+u.y*span*.40,from.z+u.z*span*.40);
   const p2=P(toward.x-v.x*span*.40,toward.y-v.y*span*.40,toward.z-v.z*span*.40);
   const steps=10,bridge=Array.from({length:steps-1},(_,j)=>{
    const t=(j+1)/steps,q=1-t;
    const c=k=>q*q*q*from[k]+3*q*q*t*p1[k]+3*q*t*t*p2[k]+t*t*t*toward[k];
    return P(c('x'),c('y'),c('z'));
   });
   tail.unshift(...contour.slice().reverse(),...bridge);
  }
  paintStemSkin(ctx,tail,from.y,metrics);
 }
 function rowGeometry(row,now=0){
  const u=units[row],root=stem(u.rootY),branches=[],joins=[],tips=[],moved=new Map();
  // Share the crown's gentle water pulse and inherit the parent's displaced
  // attachment. Different branch lengths flex differently; joints never split.
  for(const [i,b] of u.arm.branches.entries()){
   const parent=b.attachment.parent==='trunk'?null:u.arm.branches[b.attachment.parent];
   const parentPath=parent?moved.get(parent):null;
   const sample=(path,t)=>{const f=t*(path.length-1),k=Math.floor(f),a=path[k],c=path[Math.min(path.length-1,k+1)];return P(a.x+(c.x-a.x)*(f-k),a.y+(c.y-a.y)*(f-k),a.z+(c.z-a.z)*(f-k));};
   const oldRoot=b.path[0],at=parentPath?sample(parentPath,b.attachment.t):root;
   const base=P(root.x+oldRoot.x*unitScale*radialScale,root.y-oldRoot.y*unitScale,root.z+oldRoot.z*unitScale*radialScale);
   const path=b.path.map((q,k)=>{const t=k/(b.path.length-1),flex=Math.pow(t,1.6),wave=reduced?0:crown.historyWave(now*.001-(b.role==='group'?.26:.58)-t*.42);
    return P(root.x+q.x*unitScale*radialScale+at.x-base.x+flex*wave*unitScale*radialScale*(b.role==='group'?.077:b.role==='terminal-forklet'?.085:.146),root.y-q.y*unitScale+at.y-base.y,root.z+q.z*unitScale*radialScale+at.z-base.z);});
   moved.set(b,path);
   const copy={...b,path,group:null,openRoot:true};branches.push(copy);
   joins.push({branchRef:copy,at:path[0],rad:Math.max(b.width,parent?parent.width:initialMetrics.width)*.50,group:null});
   if(b.role==='content'){const k=idMap.get(b.recordId);if(k>=u.first&&k<u.first+u.count)tips[k-u.first]=path.at(-1);}
  }
  return {branches,joins,tips};
 }
 const nodeWorldY=k=>{const u=rankToUnit.get(k);return screen(rowGeometry(u.index,last).tips[k-u.first]).y;};
 const rounded=(ctx,x,y,w,h,r)=>{
  r=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
 };
 const historyScroll=delta=>{if(!Number.isFinite(delta))return false;const before=offset;offset=clamp(offset+delta,0,maxOffset);return Math.abs(before-offset)>.001;};
 const status=()=>({total,offset,maxOffset,visibleBands:visibleBands.slice(),cachedBands:1,drawnRows,drawnFaces,drawnFish,drawnUpperFish,oneStem:true,angle,kind:'continuous-3d-mesh',growthUnits:units.length,growthCounts:units.map(u=>u.count),geometrySource:'shared-crown-growth',radialScale,rootSpacing});
 function rowNodes(row,images,geometry){
  const unit=units[row],first=unit.first,out=[];
  for(let lane=0;lane<unit.count;lane++){
   const k=first+lane;if(k>=total)break;
   const {gi,item}=catalog[k],{record:r,block:b}=item;
   const point=screen(geometry.tips[lane]),depth=point.depth+unitScale*.075,style=depthStyle(point.scale,point.depth/unitScale),perspective=style.scale;
   const imgPath=b.type==='image'?b.src:b.type==='video'?b.cover:'';
   const image=imgPath?images(imgPath):null,media=!!imgPath,ready=!!(image&&image.width&&image.height);
   const ratio=Number.isFinite(Number(b.ratio))&&Number(b.ratio)>0?Number(b.ratio):1; // Reserve stable media geometry before decoding.
   const thumb=38,baseW=imgPath?Math.max(18,thumb*Math.min(1,ratio)):Math.min(62,Math.max(40,(W-44)/4-7)),baseH=imgPath?Math.max(19,thumb*Math.min(1,1/ratio)):24,w=baseW*perspective,h=baseH*perspective;
   const x=clamp(point.x,22+w/2,W-22-w/2);
   const y=point.y-h*.5-6;
   const text=String(r.title||b.title||b.text||b.note||b.url||(b.type==='video'?'视频':'记录')).replace(/\s+/g,' ').trim()||'记录';
   out.push({id:'record/'+r.id,type:'content',groupId:groups[gi].id,noteId:r.id,blockId:b.id,x,y,w,h,depth,perspective,tipY:point.y,media,video:b.type==='video',src:ready?imgPath:'',image:ready?image:null,text,opacity:style.opacity,historyBand:1,rank:k});
  }
  return layoutHistoryNodes(out);
 }
 function layoutHistoryNodes(nodes){
  // Use only each note's own growth arm. Adjacent units entering/exiting the
  // viewport cannot cause existing notes to jump to a different position.
  const placed=settleAnchors(nodes,{left:22,right:W-22,top:seamH+2,bottom:bottom-2},unitScale);
  for(const v of placed){if(v.tipY>=seamH+v.h+7)v.y=Math.min(v.y,v.tipY-v.h*.5-5);}
  return placed;
 }
 function paintHistoryLabel(ctx,v){
  const perspective=v.perspective||1,x=v.x,y=v.y-offset,w=v.w,h=v.h;
  ctx.globalAlpha=v.reveal??1;
  rounded(ctx,x-w/2,y-h/2,w,h,8*perspective);ctx.fillStyle=v.image?'#F8F8F5':'#E6EEE8';ctx.fill();
  ctx.globalAlpha=v.opacity*(v.reveal??1);
  if(v.image){const im=v.image,scale=Math.min(w/im.width,h/im.height),iw=im.width*scale,ih=im.height*scale;ctx.save();rounded(ctx,x-iw/2,y-ih/2,iw,ih,8*perspective);ctx.clip();ctx.drawImage(im,x-iw/2,y-ih/2,iw,ih);ctx.restore();}
  if(v.video){ctx.fillStyle=v.image?'#FFFFFF':'#678677';ctx.beginPath();ctx.moveTo(x-3,y-4);ctx.lineTo(x+4,y);ctx.lineTo(x-3,y+4);ctx.closePath();ctx.fill();}
 }
 function draw(ctx,now,images=()=>null){
  const dt=last?clamp(now-last,0,80):16;last=now;
  const smooth=reduced?1:1-Math.exp(-dt/100);
  crown.advance(now);angle=crown.cameraYaw();tiltX+=(targetTilt-tiltX)*smooth;
  ctx.clearRect(0,0,W,H);labels=[];visibleBands=[];drawnRows=0;drawnFaces=0;drawnFish=0;
  crown.resetFishBounds();
  paintSharedStem(ctx,crown.historyMeshMetrics());
  drawnUpperFish=offset<seamH?crown.paintDetachedCrownFish(ctx,now,stageLift-offset):0;
  if(offset<seamH+48){
   visibleBands.push(0);ctx.save();ctx.translate(0,stageLift-offset);
   crown.draw(ctx,now,images,{clear:false,omitStem:true,fish:false,advance:false,deferReadable:true});ctx.restore();
   for(const v of crown.labels()){const y=v.y+stageLift-offset;if(y+v.h/2>0&&y-v.h/2<seamH-offset)labels.push({...v,y,historyBand:0});}
  }
  {
   visibleBands.push(1);const top=Math.max(seamH,offset),low=Math.min(bottom,offset+H);
   if(low>top){
    ctx.save();ctx.beginPath();ctx.rect(0,top-offset,W,low-top);ctx.clip();
    const visible=units.filter(u=>u.max>=top-80&&u.min<=low+80),nodes=[],branches=[],joins=[];
    const metrics=crown.historyMeshMetrics(),scale=metrics.scale||100;
    // The shared crown mesher accepts actual 3D paths, not painted strokes.
    // Normalize only for its existing tube-radius calculation.
    const normalize=q=>P(q.x/scale,-(q.y-H)/scale,q.z/scale);
    const project=q=>{const t=screen(P(q.x*scale,H-q.y*scale,q.z*scale));return {...t,y:t.y-offset};};
    for(const u of visible){
     drawnRows++;const geo=rowGeometry(u.index,now);nodes.push(...rowNodes(u.index,images,geo));
     for(const b of geo.branches){b.path=b.path.map(normalize);branches.push(b);}
     for(const joint of geo.joins){joint.at=joint.branchRef.path[0];joins.push(joint);}
    }
    const show=clamp((offset-5)/35,0,1),reveal=show*show*(3-2*show);
    const visibleNodes=reveal<=.01?[]:nodes.filter(v=>{const y=v.y-offset;return y+v.h/2>top-offset&&y-v.h/2<low-offset;}).map(v=>({...v,reveal}));
    const swimmers=historyFish(now,top,low,visibleNodes);
    const fishProject=q=>{const t=screen(q);return {...t,y:t.y-offset};};
    drawnFish=swimmers.length;
    crown.setFishClip(top-offset,low-offset);
    drawnFaces=crown.paintHistoryMesh(ctx,{branches,joins,project,labelOffset:offset,fish:swimmers,fishProject},visibleNodes.filter(n=>!readable(n)),paintHistoryLabel);
    for(const v of visibleNodes){const {image,...rest}=v;labels.push({...rest,y:v.y-offset});}
    ctx.restore();
   }
  }
  const overlay=readableOverlay(ctx,labels,W,H,visibleWords,images);
  labels=[...labels.filter(v=>!readable(v)),...overlay.hits];
  // Separate the hint from hit-testing and keep a quiet permanent reading axis.
  ctx.save();ctx.font='400 10px sans-serif';ctx.textAlign='right';ctx.textBaseline='middle';ctx.fillStyle='#8D9A90';
  const hint=offset<1?'上滑追溯更多记忆':offset>=maxOffset-1?'已到最早记录 · 下滑返回':'下滑返回最新';
  if(typeof ctx.canvas?.__historyGlassHint==='function'){ctx.canvas.__historyGlassHint(hint,{top:offset>1,bottom:offset<maxOffset-1});}else{const hw=ctx.measureText(hint).width;ctx.fillStyle='#F8F8F5';ctx.fillRect(W-26-hw,H-22,hw+8,18);ctx.fillStyle='#8D9A90';ctx.fillText(hint,W-22,H-13);}ctx.restore();
 }
 function pick(x,y){
  if(x<0||x>W||y<0||y>=H)return null;
  const hit=labels.filter(v=>(v.type==='content'||v.legible)&&(v.reveal??1)>.35&&Math.abs(v.x-x)<=v.w/2+2&&Math.abs(v.y-y)<=v.h/2+2).sort((a,b)=>Number(!!b.legible)-Number(!!a.legible)||Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
  if(hit)return hit;
  if(y+offset<seamH)return crown.pick(x,y+offset-stageLift,true);
  return null; // History shaft itself is not a group navigation button.
 }
 function tip(id,recordId){const k=idMap.get(recordId);if(k!==undefined&&k>=limit){const v=labels.find(v=>v.noteId===recordId);return v?{x:v.x,y:v.y}:null;}if(offset>=seamH)return null;const p=crown.tip(id,recordId);return p?{...p,y:p.y+stageLift-offset}:null;}
 return {draw,pick,tip,hasHistory:()=>true,historyScroll,historyStatus:status,depthOrder:()=>crown.depthOrder(), setHomeMarine:id=>crown.setHomeMarine(id), homeMarine:()=>crown.homeMarine(),fishHit:(x,y)=>crown.fishHit(x,y),fishBounds:()=>crown.fishBounds(),
  historyRestore(saved){if(!saved||!Number.isFinite(saved.offset))return false;if(Number.isFinite(saved.angle)){angle=saved.angle;crown.restoreYaw(angle);}const k=idMap.get(saved.anchor);let next=saved.offset;if(k>=limit&&Number.isFinite(saved.anchorY)){const u=rankToUnit.get(k);const predicted=clamp(nodeWorldY(k)-saved.anchorY,0,maxOffset);for(let iteration=0;iteration<2;iteration++){const candidate=iteration?next:predicted,top=Math.max(seamH,candidate),low=Math.min(bottom,candidate+H);const nearby=units.filter(v=>v.max>=top-80&&v.min<=low+80);if(!nearby.includes(u))nearby.push(u);const nodes=nearby.flatMap(v=>rowNodes(v.index,()=>null,rowGeometry(v.index,last)));const anchor=nodes.find(v=>v.rank===k);if(anchor)next=clamp(anchor.y-saved.anchorY,0,maxOffset);}}offset=clamp(next,0,maxOffset);return true;},
  diagnostics(time){return {...crown.diagnostics(time),clusterCount:1,history:status(),positions:labels.map(x=>({...x}))};},
  labels:()=>labels.map(x=>({...x})),growthTimeline:()=>crown.growthTimeline(),
  focus(id){offset=0;crown.focus(id);},
  rotate(dx,dy){crown.rotate(dx,dy);angle=crown.cameraYaw();},
  tilt(gamma,beta){targetTilt=clamp(Number(gamma)||0,-35,35)*.45;crown.tilt(gamma,beta);},
  recenter(){targetTilt=0;crown.recenter();},surge(...args){crown.surge(...args);},
  setDragging(v){crown.setDragging(v);},bloom(now){crown.bloom(now);},settleUnstartedArrival(){crown.settleUnstartedArrival();}
 };
}
module.exports={createColonyScene};
