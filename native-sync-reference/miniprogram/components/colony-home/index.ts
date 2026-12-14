import { createColonyScene, type ColonyGroup, type Arrival, type ColonyScene } from '../../core/colony-v24';
import { homeMarineHoldMs } from '../../core/home-marine';
type XY = {x:number;y:number};
type Touch = {clientX?:number;clientY?:number;x?:number;y?:number};
type NativeImage = {src:string; width:number;height:number;onload:()=>void;onerror:()=>void};
type PaintContext = {setTransform(a:number,b:number,c:number,d:number,e:number,f:number):void; globalAlpha:number;fillStyle:string; beginPath:()=>void;arc:(x:number,y:number,r:number,a:number,b:number)=>void;fill:()=>void;drawImage:(img:NativeImage,x:number,y:number,w:number,h:number)=>void};
type Canvas = {width:number;height:number;getContext(type:'2d'): PaintContext|null;
  createImage(): NativeImage; requestAnimationFrame(cb:()=>void):number; cancelAnimationFrame(id:number):void};
type Frame = {node?:Canvas;width:number;height:number;left:number;top:number};
type Journey = {groupId:string;recordId:string;from:XY;start:number;done:()=>void;media:string};
type Live = {canvas:Canvas;ctx:PaintContext;scene:ColonyScene;images:Map<string, NativeImage | null>;start:number;frame:number|null;last:number;active:boolean;dirty:boolean;left:number;top:number;width:number;height:number;journey:Journey|null;coast:number;drag:{first:XY;last:XY;moved:boolean;fish:boolean;at:number;axis?:string;velocity:number}|null};
const liveMap=new WeakMap<object,Live>(), tickets=new WeakMap<object,number>(), ready=new WeakSet<object>(), signatures=new WeakMap<object,string>();
const sensorCleanup=new WeakMap<object,()=>void>(), hidden=new WeakSet<object>();
const point=(t?:Touch):XY|null=>t?{x:t.clientX??t.x??0,y:t.clientY??t.y??0}:null;
Component({
  properties:{historyResume:{type:Object,value:null as {focusId:string}|null},groups:{type:Array,value:[] as ColonyGroup[]},focusId:{type:String,value:''},reduced:{type:Boolean,value:false},motionEnabled:{type:Boolean,value:true},arrival:{type:Object,value:null as Arrival|null},homeMarine:{type:String,value:'clown'}},
  data:{fallback:false},
  lifetimes:{ready(){ready.add(this);this.initialize();},detached(){ready.delete(this);this.dispose();}},
  pageLifetimes:{hide(){hidden.add(this);this.stop();},show(){hidden.delete(this);const l=liveMap.get(this);if(l){this.observeMotion(l);this.run(l);}},resize(){if(ready.has(this))this.initialize();}},
  observers:{
    'groups,reduced,focusId'(){if(!ready.has(this))return;const sig=JSON.stringify([this.data.groups,this.data.reduced,this.data.focusId]);if(sig!==signatures.get(this))this.initialize();},
    homeMarine(id:string){const l=liveMap.get(this);if(l){l.scene.setHomeMarine(id);l.dirty=true;this.run(l);}},
    motionEnabled(){const l=liveMap.get(this);if(l){this.releaseMotion();this.observeMotion(l);}},
  },
  methods:{
    releaseMotion(){sensorCleanup.get(this)?.();sensorCleanup.delete(this);},
    observeMotion(l:Live){
      if(hidden.has(this)||this.data.reduced||!this.data.motionEnabled||sensorCleanup.has(this)||typeof wx.onDeviceMotionChange!=='function')return;
      const tilt=(sample:unknown)=>{
        const {gamma,beta}=sample as WechatMiniprogram.OnDeviceMotionChangeListenerResult;
        if(liveMap.get(this)===l&&this.data.motionEnabled)l.scene.tilt(gamma,beta);
      };
      let low:null|{x:number;y:number;z:number}=null,lastSurge=0;
      const shake=(sample:unknown)=>{
        const {x,y,z}=sample as {x:number;y:number;z:number};
        if(!low){low={x,y,z};return;}
        const dx=x-low.x,dy=y-low.y,dz=z-low.z;
        low.x+=dx*.15;low.y+=dy*.15;low.z+=dz*.15;
        const now=Date.now();
        if(Math.hypot(dx,dy,dz)>.54&&now-lastSurge>280){lastSurge=now;l.scene.surge(dx,-dy);}
      };
      wx.onDeviceMotionChange(tilt);
      wx.startDeviceMotionListening?.({interval:'game',fail:()=>{}});
      wx.onAccelerometerChange?.(shake);
      wx.startAccelerometer?.({interval:'game',fail:()=>{}});
      sensorCleanup.set(this,()=>{wx.offDeviceMotionChange?.(tilt);wx.stopDeviceMotionListening?.({fail:()=>{}});wx.offAccelerometerChange?.(shake);wx.stopAccelerometer?.({fail:()=>{}});l.scene.recenter();});
    },
    stop(){this.releaseMotion();const l=liveMap.get(this);if(l){l.active=false;l.drag=null;l.coast=0;l.scene.setDragging(false);if(l.frame!==null)l.canvas.cancelAnimationFrame(l.frame);l.frame=null;}},
    dispose(){this.stop();tickets.set(this,(tickets.get(this)||0)+1);liveMap.delete(this);},
    initialize(){
      this.dispose();const ticket=tickets.get(this);signatures.set(this,JSON.stringify([this.data.groups,this.data.reduced,this.data.focusId]));
      this.createSelectorQuery().select('#colony-canvas').fields({node:true,size:true,rect:true},r=>{
        if(!ready.has(this)||tickets.get(this)!==ticket)return;
        const frame=r as unknown as Frame,canvas=frame?.node,ctx=canvas?.getContext('2d');
        if(!canvas||!ctx||!frame.width||!frame.height||!canvas.requestAnimationFrame){this.setData({fallback:true});return;}
        const dpr=Math.min(2,wx.getWindowInfo().pixelRatio||1);
        canvas.width=Math.round(frame.width*dpr);canvas.height=Math.round(frame.height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
        const groups=this.data.groups as ColonyGroup[],arrival=this.data.arrival as Arrival|null;
        const scene=createColonyScene(groups,frame.width,frame.height,this.data.reduced,arrival,this.data.focusId,false);
        scene.setHomeMarine(this.data.homeMarine);
        if(!arrival&&(this.data.historyResume as {focusId:string}|null)?.focusId===this.data.focusId)scene.historyRestore(this.data.historyResume);
        const l:Live={canvas,ctx,scene,images:new Map(),start:Date.now(),frame:null,last:-1000,active:false,dirty:true,left:frame.left,top:frame.top,width:frame.width,height:frame.height,journey:null,coast:0,drag:null};
        liveMap.set(this,l);this.setData({fallback:false});this.observeMotion(l);this.run(l);
      }).exec();
    },
    loadImage(l:Live,path:string){
      if(!path)return null;if(l.images.has(path))return l.images.get(path)||null;
      l.images.set(path,null);
      const img=l.canvas.createImage();let triedRelative=false;img.onload=()=>{if(liveMap.get(this)===l){l.images.set(path,img);l.dirty=true;this.run(l);}};
      img.onerror=()=>{if(path.startsWith('/assets/')&&!triedRelative){triedRelative=true;img.src=path.slice(1);}};
      img.src=path;return null;
    },
    run(l:Live){
      if(l.active||hidden.has(this))return;l.active=true;
      const step=()=>{
        if(liveMap.get(this)!==l||!l.active)return;
        const now=Date.now()-l.start;
        if(l.dirty||now-l.last>=32){
          if(l.coast&&!l.drag){
            const dt=Math.min(50,now-l.last);
            const moved=l.scene.historyScroll(l.coast*dt);
            l.coast*=Math.exp(-dt/170);
            if(!moved||Math.abs(l.coast)<.025)l.coast=0;
          }
          l.scene.draw(l.ctx,now+1,src=>this.loadImage(l,src));this.drawJourney(l,now+1);l.last=now;l.dirty=false;}
        if(!this.data.reduced||l.drag)l.frame=l.canvas.requestAnimationFrame(step);else{l.active=false;l.frame=null;}
      };step();
    },
    // Query the actual canvas viewport rather than a guessed screen/card position.
    destination(groupId:string,recordId:string,callback:(p:XY|null)=>void){
      const l=liveMap.get(this);if(!l){callback(null);return;}
      this.createSelectorQuery().select('#colony-canvas').boundingClientRect(rect=>{
        const target=l.scene.tip(groupId,recordId);const r=rect as unknown as Frame;
        callback(target&&r?{x:r.left+target.x,y:r.top+target.y}:null);
      }).exec();
    },
    flyTo(groupId:string,recordId:string,from:XY,done:()=>void){
      const l=liveMap.get(this);if(!l||!l.scene.tip(groupId,recordId))return false;
      this.createSelectorQuery().select('#colony-canvas').boundingClientRect(rect=>{
        if(liveMap.get(this)!==l)return;
        const r=rect as unknown as Frame;if(!r){this.bloom();done();return;}
        const group=(this.data.groups as ColonyGroup[]).find(g=>g.id===groupId);
        const b=group?.items.find(i=>i.record.id===recordId&&(i.block.type==='image'||i.block.type==='video'))?.block;
        const media=b?.type==='image'?b.src:b?.cover||'';
        if(media)this.loadImage(l,media);
        l.journey={groupId,recordId,from:{x:Math.min(l.width-4,Math.max(4,from.x-r.left)),y:Math.min(l.height-4,Math.max(4,from.y-r.top))},start:Date.now()-l.start+1,done,media};
        l.dirty=true;this.run(l);
      }).exec();return true;
    },
    drawJourney(l:Live,now:number){
      const j=l.journey;if(!j)return;const p=l.scene.tip(j.groupId,j.recordId);
      if(!p){l.scene.bloom(now);l.journey=null;j.done();return;}
      const t=Math.min(1,Math.max(0,(now-j.start)/1120)),ease=t*t*(3-2*t);
      const x=j.from.x+(p.x-j.from.x)*ease,y=j.from.y+(p.y-j.from.y)*ease-Math.sin(Math.PI*t)*Math.min(82,Math.max(34,Math.hypot(p.x-j.from.x,p.y-j.from.y)*.24));
      const size=76*(.16+.34*Math.sin(Math.PI*t)),ctx=l.ctx;
      ctx.globalAlpha=t>.91?(1-t)/.09:1;
      const media=j.media?this.loadImage(l,j.media):null,img=media||this.loadImage(l,'/assets/v16/coral-coral.png');
      if(img){const f=size/Math.max(img.width,img.height,1),w=img.width*f,h=img.height*f;ctx.drawImage(img,x-w/2,y-h/2,w,h);}
      else{ctx.fillStyle='#FF765B';ctx.beginPath();ctx.arc(x,y,Math.max(3,size*.13),0,Math.PI*2);ctx.fill();}ctx.globalAlpha=1;
      if(t>=1){l.journey=null;l.scene.bloom(now);j.done();}
    },
    bloom(){const l=liveMap.get(this);if(l){l.scene.bloom(Date.now()-l.start+1);l.dirty=true;this.run(l);}},
    start(e:WechatMiniprogram.TouchEvent){
      const l=liveMap.get(this);if(!l)return;
      const touch=e.touches[0] as Touch,p=point(touch);
      if(!p||e.touches.length!==1){l.drag=null;return;}
      const fish=!this.data.focusId&&l.scene.fishHit(touch.x??p.x-l.left,touch.y??p.y-l.top);
      l.coast=0;l.drag={velocity:0,first:p,last:p,moved:false,fish,at:Date.now()};
    },
    move(e:WechatMiniprogram.TouchEvent){const l=liveMap.get(this),d=l?.drag,p=point(e.touches[0]);if(!l||!d||!p)return;
      if(!d.moved&&Math.hypot(p.x-d.first.x,p.y-d.first.y)<5)return;if(!d.axis){
        const x=Math.abs(p.x-d.first.x),y=Math.abs(p.y-d.first.y);
        if(l.scene.hasHistory()&&Math.max(x,y)<12&&Math.abs(x-y)<3)return;
        d.axis=l.scene.hasHistory()&&y>=x?'history':'rotate';
      }
      d.moved=true;l.scene.setDragging(true);
      if(d.axis==='history'){
        const now=Date.now(),dy=d.last.y-p.y;
        d.velocity=d.velocity*.55+Math.max(-2.2,Math.min(2.2,dy/Math.max(8,now-d.at)))*.45;
        d.at=now;l.scene.historyScroll(dy);
      }else l.scene.rotate(p.x-d.last.x,p.y-d.last.y);
      d.last=p;l.dirty=true;this.run(l);},
    end(e:WechatMiniprogram.TouchEvent){const l=liveMap.get(this),d=l?.drag,t=e.changedTouches[0] as Touch;if(!l||!d||e.touches.length)return;
      l.drag=null;l.scene.setDragging(false);
      if(d.axis==='history'&&!this.data.reduced&&Date.now()-d.at<100)l.coast=d.velocity;
      const end=point(t);
      if(!d.moved&&d.fish&&end&&Math.hypot(end.x-d.first.x,end.y-d.first.y)<5&&Date.now()-d.at>=homeMarineHoldMs){this.triggerEvent('fishhold',{});return;}
      if(!d.moved&&t){const pick=l.scene.pick(t.x??d.first.x-l.left,t.y??d.first.y-l.top);
        if(pick?.type==='content')this.triggerEvent('openrecord',{noteId:pick.noteId,blockId:pick.blockId,historyResume:l.scene.hasHistory()?{focusId:this.data.focusId,offset:l.scene.historyStatus().offset,angle:l.scene.historyStatus().angle||0,anchor:pick.noteId,anchorY:pick.y}:null});
        else if(pick?.type==='group')this.triggerEvent('focusgroup',{id:pick.groupId});
        else if(pick?.type==='overview')this.triggerEvent('focusgroup',{id:'all'});
      }},
    cancel(){const l=liveMap.get(this);if(l){l.drag=null;l.scene.setDragging(false);}},
  },
});
