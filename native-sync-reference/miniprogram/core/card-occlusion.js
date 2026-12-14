/* Drawable card surfaces sit above their supporting twig. Other branches
 * still occlude them according to their projected depth, not quad average.
 */
function slice(polygon,depth,keepNear){
 const out=[];
 let a=polygon[polygon.length-1],prev=keepNear?a.depth>=depth:a.depth<=depth;
 for(const b of polygon){
  const next=keepNear?b.depth>=depth:b.depth<=depth;
  if(next!==prev){
   const t=(depth-a.depth)/(b.depth-a.depth);
   out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,depth});
  }
  if(next)out.push(b);
  a=b;prev=next;
 }
 return out;
}
function splitForCards(faces,labels,yOffset=0){
 const cards=labels.filter(l=>l.type==='content'&&l.opacity>0).map(l=>({z:l.depth,
  x0:l.x-l.w*.5,x1:l.x+l.w*.5,y0:l.y-yOffset-l.h*.5,y1:l.y-yOffset+l.h*.5})).sort((a,b)=>a.z-b.z);
 if(!cards.length)return faces;
 const out=[];
 for(const face of faces){
  const pts=face.projected;
  let minZ=Infinity,maxZ=-Infinity,minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const p of pts){minZ=Math.min(minZ,p.depth);maxZ=Math.max(maxZ,p.depth);minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
  let residual=pts;
  for(const c of cards){
   if(residual.length<3)break;
   if(!Number.isFinite(c.z))continue;
   if(c.z<=minZ+1e-6)continue;
   if(c.z>=maxZ-1e-6)break;
   if(c.x1<minX||c.x0>maxX||c.y1<minY||c.y0>maxY)continue;
   const lower=slice(residual,c.z,false);
   residual=slice(residual,c.z,true);
   if(lower.length>=3)out.push({...face,projected:lower,z:lower.reduce((sum,p)=>sum+p.depth,0)/lower.length});
  }
  if(residual===pts)out.push(face);
  else if(residual.length>=3)out.push({...face,projected:residual,z:residual.reduce((sum,p)=>sum+p.depth,0)/residual.length});
 }
 return out;
}
module.exports={splitForCards};
