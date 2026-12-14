/* Cornotes: bounded, continuous screen separation for 3D anchors.
 * The layout never switches a note to a discrete grid cell during rotation.
 * Different depth layers may overlap; the same Canvas paints near over far.
 */
const clamp=(v,lo,hi)=>lo>hi?(lo+hi)*.5:Math.min(hi,Math.max(lo,v));
const finite=(v,f=0)=>Number.isFinite(v)?v:f;
const ease=(lo,hi,v)=>{const a=clamp((v-lo)/(hi-lo),0,1);return a*a*(3-2*a);};
function depthStyle(scale,z){
    return {scale:clamp(1+(finite(scale,1)-1)*2.10,.70,1.34),
            opacity:.63+.37*ease(-.9,.45,finite(z))};
}
// Soft depth attenuation permits real stacking outside one narrow layer.
// Deterministic subpixel bias makes two coincident anchors separate smoothly.
function settleAnchors(items,bounds,depthUnit=1){
    const bases=items.map((e,i)=>({
        e,x:e.x,y:e.y,i,
        max:e.type==='group'?12:(items.length>14?18:22),
    }));
    const place=(r,x,y)=>{
        const dx=x-r.x,dy=y-r.y,f=Math.max(1,Math.hypot(dx,dy)/r.max);
        r.e.x=clamp(r.x+dx/f,bounds.left+r.e.w*.5,bounds.right-r.e.w*.5);
        r.e.y=clamp(r.y+dy/f,bounds.top+r.e.h*.5,bounds.bottom-r.e.h*.5);
    };
    for(const a of bases)place(a,a.x,a.y);
    for(let pass=0;pass<4;pass++){
        const force=bases.map(()=>({x:0,y:0}));
        for(let i=0;i<bases.length;i++)for(let j=i+1;j<bases.length;j++){
            const a=bases[i].e,b=bases[j].e;
            if(a.type==='overview'||b.type==='overview')continue;
            const depth=Math.abs(finite(a.depth)-finite(b.depth))/depthUnit;
            const affinity=1-ease(.06,.38,depth);
            if(affinity===0)continue;
            const w=(a.w+b.w)*.5+3,h=(a.h+b.h)*.5+4;
            const dx=(b.x-a.x+.35)/w,dy=(b.y-a.y+.53)/h;
            const sx=Math.max(0,1-Math.abs(dx)),sy=Math.max(0,1-Math.abs(dy));
            if(!sx||!sy)continue;
            const n=Math.hypot(dx,dy,.31),f=5.8*affinity*sx*sy/n;
            force[i].x-=dx*f;force[i].y-=dy*f;
            force[j].x+=dx*f;force[j].y+=dy*f;
        }
        for(const [i,r] of bases.entries())place(r,r.e.x+force[i].x,r.e.y+force[i].y);
    }
    return items;
}
module.exports={depthStyle,settleAnchors};
