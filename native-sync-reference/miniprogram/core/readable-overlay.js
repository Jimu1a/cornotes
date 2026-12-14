'use strict';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const offsets=[[0,0],[0,-9],[-12,0],[12,0],[0,9],[-20,-9],[20,-9],[0,-20],[-23,13],[23,13],[0,20],[-33,0],[33,0],[-27,-20],[27,-20],[0,-30],[0,30]];
const readable=v=>v.type==='group'||v.type==='overview'||(v.type==='content'&&!v.media);
const box=(e,p=0)=>({l:e.x-e.w/2-p,r:e.x+e.w/2+p,t:e.y-e.h/2-p,b:e.y+e.h/2+p,id:e.id});
const collides=(a,b)=>a.l<b.r&&a.r>b.l&&a.t<b.b&&a.b>b.t;
function ellipsis(ctx,text,limit){
 const chars=Array.from(String(text??'').replace(/\s+/gu,' ').trim());
 if(chars.length<=12&&ctx.measureText(chars.join('')).width<=limit)return chars.join('');
 let n=Math.min(12,chars.length);
 while(n>0&&ctx.measureText(chars.slice(0,n).join('')+'…').width>limit)n--;
 return n?chars.slice(0,n).join('')+'…':'';
}
function readableOverlay(ctx,nodes,W,H,prev,images=()=>null){
 const left=18,right=W-18,top=29,bottom=H-29;
 if(right-left<54||bottom-top<22)return {hits:[],badges:[]};
 ctx.save();ctx.globalAlpha=1;
 const mediaBoxes=nodes.filter(x=>x.type==='content'&&x.media).map(e=>box(e,3));
 const occupied=[],hits=[],badges=[];
 const rank=e=>e.active||e.arrival?0:e.type==='overview'?1:prev.has(e.id)?2:e.type==='group'?3:4;
 const candidates=nodes.filter(readable).filter(e=>(e.reveal??1)>=.45&&(e.opacity>.4||e.active))
   .sort((a,b)=>rank(a)-rank(b));
 const limit=W<360?5:7;
 let count=0;
 for(const e of candidates){
  const important=e.active||e.arrival;
  if(e.type==='content'&&!important&&count>=limit)continue;
  const isGroup=e.type==='group',overview=e.type==='overview';
  const font=(important||isGroup?'600 ':'500 ')+(important?12:11)+'px sans-serif';
  ctx.font=font;
  const max=clamp(Math.max(e.w,important?92:67),42,Math.min(right-left,important?144:112));
  const lead=isGroup?27:16,h=important?24:22;
  const shown=ellipsis(ctx,e.text,max-lead);
  if(!shown)continue;
  const w=Math.min(max,Math.max(overview?42:36,Math.ceil(ctx.measureText(shown).width)+lead));
  const make=(x,y)=>({...e,x:clamp(x,left+w/2,right-w/2),y:clamp(y,top+h/2,bottom-h/2),
                        w,h,font,shown,legible:true,opacity:1});
  const free=(v,allowMedia=false)=>{const checked=box(v,3);return !occupied.some(b=>collides(checked,b))&&(allowMedia||!mediaBoxes.some(b=>collides(checked,b)));};
  let pos=null;
  for(const [dx,dy] of offsets){const trial=make(e.x+dx,e.y+dy);if(free(trial)){pos=trial;break;}}
  if(!pos&&important){
   for(const y of [top+12,bottom-12])for(const x of [e.x,left+70,right-70]){
    const trial=make(x,y);
    if(free(trial)){pos=trial;break;}
   }
   if(!pos){const trial=make(e.x,top+12);if(free(trial,true))pos=trial;}
  }
  if(!pos)continue;
  if(e.type==='content')count++;
  occupied.push(box(pos,3));hits.push(pos);
 }
 // Place numeric badges beside their projected media, not inside a depth cut.
 for(const e of nodes)if(e.type==='content'&&e.media&&e.collectionId&&e.opacity>.4&&(e.reveal??1)>=.45){
  const shown=e.collectionCount+' 项',font='600 10px sans-serif';ctx.font=font;
  const w=Math.ceil(ctx.measureText(shown).width)+12,h=18;
  const q={id:e.id,type:'badge',x:e.x+e.w/2+5+w/2,y:e.y+e.h/2-h/2,w,h,font,shown};
  const px=q.x+w/2>right?e.x-e.w/2-5-w/2:q.x;q.x=px;
  const a=box(q,2);
  if(a.l>=left&&a.r<=right&&a.t>=top&&a.b<=bottom&&!occupied.some(b=>collides(a,b))&&!mediaBoxes.some(b=>collides(a,b))){
   occupied.push(a);badges.push(q);
  }
 }
 for(const v of [...hits,...badges]){
  const x=v.x-v.w/2,y=v.y-v.h/2,r=8;
  ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+v.w-r,y);ctx.quadraticCurveTo(x+v.w,y,x+v.w,y+r);
  ctx.lineTo(x+v.w,y+v.h-r);ctx.quadraticCurveTo(x+v.w,y+v.h,x+v.w-r,y+v.h);
  ctx.lineTo(x+r,y+v.h);ctx.quadraticCurveTo(x,y+v.h,x,y+v.h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
  ctx.fillStyle=v.active?'#F7E8DE':v.airyText?'#F5E9EC':'#E6F0EA';ctx.fill();
  if(v.type==='group'){
   const icon=images('/assets/v29/icons/'+v.icon+'.png');
   if(icon&&icon.width)ctx.drawImage(icon,x+7,v.y-6,12,12);
   else{ctx.fillStyle='#A84F45';ctx.beginPath();ctx.arc(x+12,v.y,2.4,0,Math.PI*2);ctx.fill();}
  }
  ctx.fillStyle=v.active?'#743D34':v.airyText?'#593C46':'#34493E';
  ctx.font=v.font;ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(v.shown,v.x+(v.type==='group'?6:0),v.y+.5);
 }
 ctx.restore();prev.clear();for(const e of hits)prev.add(e.id);
 return {hits,badges};
}
module.exports={readable,readableOverlay};
