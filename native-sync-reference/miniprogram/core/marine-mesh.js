'use strict';
// Cornotes marine collection: smooth parametric solids, sculpted fins, articulated
// limbs, coherent pastel lighting. Local axes: x forward, y up, z lateral.
const M={
 clown:[1,1,.010],puffer:[.82,.72,.008],shrimp:[1.12,.86,.012],octopus:[.78,1.12,.0065],
 whale:[.73,.7,.0048],jelly:[.58,1.3,.004],turtle:[.68,.8,.0055],seahorse:[.76,.9,.0075],
 ray:[.88,.7,.0055],starfish:[.47,.65,.003],nudibranch:[.59,.65,.005],squid:[1.06,.95,.007],dolphin:[1.18,.85,.007],sponge:[.76,.72,.004]
};
const motionFor=k=>M[k]||M.clown;
const cache=new Map(), TAU=Math.PI*2;
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>mul(a,1/(Math.hypot(...a)||1)),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),light=norm([.35,.86,.52]);
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
const color=(base,n)=>{const c=rgb(base),v=.5+.5*dot(norm(n),light),lo=mix(c,[105,117,118],.21),hi=mix(c,[255,253,248],.37);return '#'+mix(lo,hi,v).map(x=>x.toString(16).padStart(2,'0')).join('');};
// Anatomy-specific stroke, recovery and attitude. Path advances monotonically;
// strokes alter speed and body pose without snapping at the edges or changing depth order.
const choreography={
 // frequency Hz, path pace, surge, vertical lift, nod, bank, yaw, kind
 puffer:     [.98,.70,.062,.030,.055,.095,.060,'hover'],
 shrimp:     [.75,.81,.155,.025,.165,.030,.048,'snap'],
 octopus:    [.60,.65,.134,.050,.116,.060,.070,'pull'],
 whale:      [.37,.65,.112,.037,.186,.060,.036,'fluke'],
 jelly:      [.66,.50,.125,.084,.035,.055,.060,'pulse'],
 turtle:     [.57,.76,.131,.026,.075,.126,.055,'paddle'],
 seahorse:   [1.13,.60,.041,.037,.094,.035,.078,'hover'],
 ray:        [.55,.92,.131,.043,.071,.170,.067,'wing'],
 starfish:   [.31,.39,.035,.030,.138,.244,.158,'drift'],
 nudibranch: [.54,.44,.058,.012,.040,.068,.040,'creep'],
 squid:      [.79,.97,.154,.028,.115,.084,.067,'jet'],
 dolphin:    [.76,1.08,.147,.073,.195,.102,.065,'fluke'],
 sponge:     [.27,.34,.023,.049,.190,.254,.148,'drift'],
};
function creatureMotion(kind,seconds,index,reduced=false){
 const m=choreography[kind];
 if(!m||reduced)return null;
 const [hz,pace,accel,bob,pitch,roll,yaw,mode]=m;
 const rad=2*Math.PI*hz, a=seconds*rad+index*1.69, s=Math.sin(a), c=Math.cos(a);
 const ease=.5+.5*Math.sin(a-.72), ret=Math.sin(a-.72);
 // Pulse shapes are continuous and use independent stroke/glide phases.
 let stroke=s;
 if(mode==='snap')stroke=2*ease**2.4-1;
 if(mode==='jet'||mode==='pulse')stroke=.73*s+.27*Math.sin(a*2-.8);
 if(mode==='hover')stroke=.72*s+.28*Math.sin(a*2+.54);
 if(mode==='paddle'||mode==='pull')stroke=.83*s+.17*Math.sin(a*2-.55);
 if(mode==='drift')stroke=kind==='starfish'?.72*s:0; // flexible arm tips, rigid floating sponge
 return {
  travel:seconds*pace+accel*(s+(mode==='jet'||mode==='snap'?.17*Math.sin(2*a-.6):0))/rad,
  lift:bob*(.78*Math.sin(a-.82)+.22*Math.sin(a*.47+.5)),
  pitch:pitch*(mode==='drift'?.72*ret+.28*Math.sin(a*.73):ret),
  roll:roll*(.72*Math.sin(a*.53+.7)+.28*c),
  yaw:yaw*(.70*Math.sin(a*.48)+.30*s),
  stroke,
 };
}

function marineMesh(kind,tail=0,index=0,detail=true){
 const phase=Math.round(Math.max(-1,Math.min(1,tail))*8)/8,key=kind+'/'+phase+'/'+(index%2)+'/'+detail;
 if(cache.has(key))return cache.get(key);
 const q=phase,faces=[];
 const face=(pts,base,n)=>faces.push({pts,color:color(base,n)});
 const sculpted=kind!=='clown';
 function body(cx,cy,cz,rx,ry,rz,base,opts={}){
  const n=detail?(opts.n||14):Math.max(5,Math.round((opts.n||14)*.68)),m=detail?(opts.m||16):Math.max(6,Math.round((opts.m||16)*.72)),span=opts.span||Math.PI,at=(a,b)=>{
   const x=Math.cos(a),r=Math.sin(a),f=1+(opts.plump||0)*x;
   return [cx+rx*x,cy+ry*r*Math.cos(b)*f+(opts.bend||0)*x*x,cz+rz*r*Math.sin(b)*f];
  };
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
   const a=i*span/n,A=(i+1)*span/n,b=j*TAU/m,B=(j+1)*TAU/m,t=(a+A)/2,v=(b+B)/2,x=Math.cos(t);
   const c=typeof base==='function'?base(x,Math.cos(v)):base;
   face([at(a,b),at(A,b),at(A,B),at(a,B)],c,sculpted?
        [Math.cos(t)/rx,Math.sin(t)*Math.cos(v)/ry,Math.sin(t)*Math.sin(v)/rz]:
        [Math.cos(t),Math.sin(t)*Math.cos(v),Math.sin(t)*Math.sin(v)]);
  }
 }
 function tube(points,radii,base,sides=8){
  if(!detail){sides=Math.max(6,sides-2);if(points.length>8){const idx=Array.from({length:8},(_,i)=>Math.round(i*(points.length-1)/7));points=idx.map(i=>points[i]);radii=idx.map(i=>radii[i]);}}
  let previousU=null;
  const rings=points.map((p,i)=>{
   const tangent=norm(sub(points[Math.min(points.length-1,i+1)],points[Math.max(0,i-1)]));
   const base=norm(cross(tangent,Math.abs(tangent[1])>.85?[1,0,0]:[0,1,0]));
   // Parallel-transport the profile on the two continuous shell curves;
   // switching reference axes mid-curve produces creases at the neck/tail.
   const transported=previousU?sub(previousU,mul(tangent,dot(previousU,tangent))):base;
   const u=(kind==='shrimp'||kind==='seahorse')&&Math.hypot(...transported)>.01?norm(transported):base;
   const v=norm(cross(tangent,u));previousU=u;
   return Array.from({length:sides},(_,j)=>{const a=j*TAU/sides,n=add(mul(u,Math.cos(a)),mul(v,Math.sin(a)));return {p:add(p,mul(n,radii[i])),n};});
  });
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<sides;j++){
   const k=(j+1)%sides,a=rings[i][j],b=rings[i+1][j],c=rings[i+1][k],d=rings[i][k];
   face([a.p,b.p,c.p,d.p],typeof base==='function'?base((i+.5)/(rings.length-1),(j+.5)*TAU/sides):base,add(a.n,d.n));
  }
 }
 const path=(a,b,c,d,n=9)=>Array.from({length:n+1},(_,i)=>{const t=i/n,u=1-t;return a.map((v,j)=>u*u*u*v+3*u*u*t*b[j]+3*u*t*t*c[j]+t*t*t*d[j]);});
 function limb(a,b,c,d,r,base,n=9){
  const p=path(a,b,c,d,n),rr=p.map((_,i)=>r*(.88+.22*Math.sin(i/n*Math.PI))*(1-Math.pow(i/n,1.7))+.0008);
  tube(p,rr,base);
 }
 // Thick rounded fin: elliptical cross sections close both ends; no paper triangles.
 function fin(a,b,c,d,width,depth,base,axis=[0,0,1],n=9){
  if(!detail)n=Math.max(5,Math.round(n*.7));const sides=detail?10:7;
  const p=path(a,b,c,d,n),rings=p.map((v,i)=>{
   const t=i/n,tan=norm(sub(p[Math.min(n,i+1)],p[Math.max(0,i-1)])),u=norm(cross(tan,axis)),w=norm(cross(tan,u));
   const r=Math.pow(Math.sin(Math.PI*t),.75);
   return Array.from({length:sides},(_,j)=>{const h=j*TAU/sides,normal=add(mul(u,Math.cos(h)),mul(w,Math.sin(h)));return {p:add(v,add(mul(u,width*r*Math.cos(h)),mul(w,depth*r*Math.sin(h)))),n:normal};});
  });
  for(let i=0;i<n;i++)for(let j=0;j<sides;j++){const k=(j+1)%sides,A=rings[i][j],B=rings[i+1][j],C=rings[i+1][k],D=rings[i][k];face([A.p,B.p,C.p,D.p],base,add(A.n,D.n));}
 }
 const tailFin=(root,x,w,base,vertical=true)=>{
  for(const sign of [-1,1]){
   if(vertical)fin([root,0,0],[root-.022,sign*w*.28,q*.014],[x+.012,sign*w,q*.019],[x,sign*w*.88,q*.022],.024,.004,base);
   else fin([root,0,0],[root-.028,q*.012,sign*w*.28],[x+.009,q*.020,sign*w],[x-.005,q*.024,sign*w*.88],.023,.004,base,[0,1,0]);
  }
 };
 let eye=null;
 const paddle=(x,y,z,base,back=.065)=>{const sign=Math.sign(z);fin([x,y,z],[x-.02,y-.014,z+sign*.027],[x-back*.65,y-.042+q*.012,z+sign*.048],[x-back,y-.042+q*.018,z+sign*.043],.023,.006,base,[0,1,0]);};
 switch(kind){
 case 'clown':{
  const orange=index?'#F4AE69':'#FF886B',bands=x=>(x>-.61&&x<-.32)||(x>.30&&x<.59)||(index&&x>-.12&&x<.04);
  body(0,0,0,.103,.066,.052,(x,y)=>bands(x)?'#F8F6EB':orange,{plump:.15,n:24,m:18});
  tailFin(-.088,-.162,.039,orange);
  fin([-.057,.041,0],[-.035,.091,0],[.025,.091,0],[.053,.041,0],.012,.004,orange);
  for(const sign of [-1,1])paddle(.038,-.004,sign*.042,'#F6B087',.058);
  eye=[.074,.019,.036];break;
 }
 case 'puffer':{
  const inflate=1+.050*q;
  body(.004,0,0,.092*inflate,.079*inflate,.070*inflate,(x,y)=>y<-.28?'#F8E1B5':'#E6BB7C',{n:18,m:20,plump:.08});
  for(let i=0;i<12;i++){const a=i*TAU/12,x=-.046+.023*(i%3),wave=1-.10*(i%3);
   body(x,.073*Math.cos(a)*wave,.065*Math.sin(a)*wave,.0065,.0058,.0058,i%3?'#C89555':'#AE8050',{n:5,m:7});}
  tailFin(-.078,-.139,.034,'#E5B675');
  for(const sign of [-1,1])fin([.014,-.012,sign*.056],[-.006,-.026+q*sign*.014,sign*.083],[-.0172,-.054+q*.012+q*sign*.022,sign*(.104+.009*q)],[-.034,-.054+q*.018+q*sign*.022,sign*.099],.023,.006,'#F4D9A4',[0,1,0]);
  body(.091,-.010,0,.009,.008,.012,'#C79661',{n:9,m:10});eye=[.066,.026,.048];break;
 }
 case 'shrimp':{
  // Red crayfish: broad claws and a compact, nearly straight shell.
  // Keep the existing id so a saved shrimp choice upgrades in place.
  const red='#D87158',shell='#E58469',light='#F3A38B',claw='#DF775F';
  body(.033,.002,0,.066,.038,.040,(x,y)=>y<-.22?light:shell,{n:22,m:20,plump:.17});
  const tail=path([-.006,-.001,0],[-.05,-.006,0],[-.10+q*.008,-.014+q*.014,0],[-.127+q*.012,-.032+q*.024,q*.009],24);
  tube(tail,tail.map((_,i)=>.029-.017*i/24),t=>Math.cos(t*TAU*4)>.52?light:red,15);
  for(const side of [-1,1]){
   const z=side, bend=q*.024, tuck=q*.012;
   fin([-.119+tuck,-.030+bend,0],[-.133+tuck,-.035+bend,.013*z],[-.152+tuck,-.040+bend,.034*z+q*.010],[-.167+tuck,-.036+bend,.042*z],.017,.006,shell,[0,1,0],13);
   const y=(side>0?-.003:.013)+q*(side>0?.009:-.006), f=side>0?.007:-.003, w=side>0?1:.88, Z=(.064+q*.010)*z;
   const cx=.112+f;
   const arm=path([.052,-.013,.029*z],[.064,-.017,.059*z],[.085,y,.074*z],[cx-.017,y,Z],10);
   tube(arm,arm.map((_,i)=>.009+.003*i/10),red,10);
   body(cx,y,Z,.028*w,.021*w,.023*w,claw,{n:19,m:17,plump:.09});
   // Leave a visible rounded notch between the two fingers.
   fin([cx+.008,y,Z+.011*z],[cx+.025,y,Z+.029*z],[cx+.048,y+.002,Z+.027*z],[cx+.055,y+.002,Z+.010*z],.012*w,.012*w,claw,[0,1,0],14);
   fin([cx+.009,y,Z-.011*z],[cx+.040,y,Z-.026*z],[cx+.049,y+.001,Z-.022*z],[cx+.052,y+.002,Z-.010*z],.010*w,.009*w,light,[0,1,0],14);
   limb([.081,.026,.017*z],[.102,.047,.022*z],[.109,.048,.035*z],[.126,.046+q*.004,.043*z],.0031,red,8);
  }
  fin([-.121+q*.012,-.030+q*.024,0],[-.140+q*.012,-.035+q*.024,0],[-.155+q*.012,-.043+q*.024,q*.009],[-.170+q*.012,-.038+q*.024,q*.008],.014,.007,light,[0,1,0],12);
  eye=[.080,.022,.026];break;
 }
 case 'octopus':{
  for(let i=0;i<8;i++){const a=i*TAU/8,dx=Math.cos(a),dz=Math.sin(a),w=.018*q*Math.cos(a+index),pull=.019*q;
   limb([dx*.031,-.014,dz*.030],[dx*.056-w*.7,-.061,dz*.061],[dx*(.103+pull)+w,-.084+.010*q,dz*(.107+pull)],[dx*(.079+pull)+w,-.060+.043*q,dz*(.105+pull)],.019,i%2?'#BE8CAD':'#D3A4C1',14);
   if(detail)for(let j=0;j<3;j++){const t=.40+j*.14;body(dx*(.032+t*.073),-.045-t*.029,dz*(.032+t*.071),.006,.004,.006,'#EED1E0',{n:6,m:7});}}
  body(0,.038,0,.070,.071,.065,(x,y)=>y<-.22?'#CA91B6':'#D6A8C6',{n:22,m:20,plump:.05});eye=[.047,.032,.044];break;
 }
 case 'dolphin':{
  // Bottlenose profile: rounded forehead, offset narrow bill, swept fin and paired horizontal flukes.
  const blue='#78AFC7',back='#6198B4',belly='#D5E8EB';
  body(.003,.010,0,.137,.053,.043,(x,y)=>y<-.40?belly:y>.26?back:blue,{n:26,m:24,plump:.21,bend:-.024});
  body(.091,.015,0,.039,.033,.035,(x,y)=>y<-.46?belly:blue,{n:22,m:20,plump:.04,bend:-.007});
  const bill=path([.098,-.010,0],[.121,-.018,0],[.143,-.016,0],[.179,-.008,0],14);
  tube(bill,bill.map((_,i)=>i===14?.002:.018-.010*i/14),(t,a)=>Math.sin(a)<-.28?belly:'#A2C8D8',15);
  const stalk=path([-.083,-.009,0],[-.112,-.032,0],[-.128,-.036+q*.016,q*.003],[-.151,-.022+q*.026,q*.004],14);
  tube(stalk,stalk.map((_,i)=>.025-.015*i/14),blue,13);
  for(const sign of [-1,1]){
   fin([-.146,-.023+q*.025,q*.004],[-.155,-.024+q*.033,.031*sign+q*.005],[-.166,-.023+q*.045,.064*sign+q*.006],[-.188,-.016+q*.058,.074*sign+q*.006],.023,.005,back,[0,1,0],14);
   fin([.054,-.015,.025*sign],[.031,-.038,.043*sign],[.004,-.072,.057*sign],[-.018,-.073,.056*sign],.017,.005,'#83B5CC',[0,0,1],14);
  }
  fin([.040,.034,0],[.031,.084,0],[-.028,.103,0],[-.063,.042,0],.030,.008,back,[0,0,1],16);
  eye=[.097,.009,.032];break;
 }
 case 'whale':{
  const dolphin=kind==='dolphin',base=dolphin?'#93B9CE':'#91BEC9';
  body(.009,.0,0,dolphin?.121:.131,dolphin?.049:.065,dolphin?.041:.061,(x,y)=>y<-.35?'#D9E9E5':base,{n:22,m:18,plump:dolphin?.22:.34,bend:dolphin?-.015:-.006});
  if(dolphin){body(.096,.006,0,.037,.031,.027,'#9DBFD1',{n:15,m:15});tube([[.099,-.009,0],[.117,-.012,0],[.142,-.014,0],[.151,-.013,0]],[.022,.017,.012,.007],'#B8D6E0',9);}
  tube([[-.065,-.010,0],[-.098,-.011,0],[-.123,-.005+.015*q,q*.004],[-.141,.001+.031*q,q*.006]],
       [dolphin?.025:.035,dolphin?.018:.026,.013,.010],base,11);
  for(const sign of [-1,1])fin([-.130,.024*q,0],[-.158,.031*q,sign*.021],[-.185,.044*q,sign*.075],[-.199,.056*q,sign*.066],.023,.004,'#7FB1BD',[0,1,0]);
  if(!dolphin&&detail)for(let i=0;i<3;i++)fin([.067-i*.022,-.046,0],[.055-i*.022,-.053,.024],[.031-i*.015,-.054,.029],[.019-i*.012,-.051,.015],.004,.002,'#A7C8CB',[0,1,0]);
  for(const sign of [-1,1])paddle(.036,-.025,sign*.043,base,dolphin?.061:.074);
  if(dolphin)fin([-.043,.033,0],[-.035,.076,0],[-.067,.086,0],[-.072,.037,0],.014,.005,base);
  eye=[dolphin?.085:.096,.013,dolphin?.031:.043];break;
 }
 case 'jelly':{
  const squash=1+.19*q;
  // True umbrella dome along vertical axis; closed skirt beneath it.
  const n=12,m=24;
  const at=(a,b)=>{
   const rim=Math.pow(Math.sin(a),6)*Math.cos(8*b),r=(.079+.004*rim)*Math.sin(a)/squash;
   return [r*Math.cos(b),.017+.073*Math.cos(a)*squash-.0045*rim,r*Math.sin(b)];
  };
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){const a=Math.PI*.57*i/n,A=Math.PI*.57*(i+1)/n,b=j*TAU/m,B=(j+1)*TAU/m;
   face([at(a,b),at(A,b),at(A,B),at(a,B)],i>=n-2?(j%3===0?'#C7B3DD':'#D7C7E9'):'#E4DAF2',[Math.sin((a+A)/2)*Math.cos((b+B)/2),Math.cos((a+A)/2),Math.sin((a+A)/2)*Math.sin((b+B)/2)]);}
  body(0,.001,0,.074,.012,.074,'#B8ADD5',{n:10,m:14});
  for(let i=0;i<8;i++){const a=i*TAU/8,x=.052*Math.cos(a),z=.052*Math.sin(a),s=.016*q*Math.cos(a+index);
   limb([x,-.005,z],[x-.011,-.042,z+.017],[x+.025+s,-.092,z-.007],[(x+.007+s)*(1-.19*q),-.124+(i%3)*.018+.029*q,(z+s)*(1-.19*q)],i%2?.0045:.006,'#C6ADD9',14);}
  for(const sign of [-1,1])fin([sign*.012,-.008,0],[sign*.039,-.041,.008],[sign*.015,-.074,.023],[sign*.024,-.102,.008],.013,.006,'#DFD0EB');
  break;
 }
 case 'turtle':{
  const shell='#91B39A';
  body(-.015,-.008,0,.088,.038,.065,'#D2DDB6',{n:16,m:18});
  body(-.021,.012,0,.089,.056,.066,(x,y)=>y>-.21?'#83A98C':'#B7CCA4',{n:22,m:20});
  body(-.020,-.004,0,.092,.013,.067,'#ABC4A3',{n:18,m:20});
  // Small inset scute shapes sit on top of the curved shell, not a flat texture.
  if(detail){body(-.020,.065,0,.029,.005,.023,'#A3BF98',{n:12,m:12});for(const x of [-.065,.021])for(const z of [-.029,.029])body(x,.047,z,.021,.005,.018,'#9EBB98',{n:9,m:10});}
  body(.080,-.003,0,.029,.022,.024,'#97B995',{n:13,m:15});
  body(.099,.000,0,.032,.025,.029,'#B6D0A5',{n:16,m:16,plump:.07});
  for(const sign of [-1,1]){
   const stroke=q*(sign>0?1:.82);
   fin([.039,-.018,sign*.046],[.019+stroke*.023,-.032+stroke*.031,sign*.073],[-.01365+stroke*.052,-.060+stroke*.054,sign*.094],[-.042+stroke*.061,-.060+stroke*.064,sign*.089],.023,.006,'#A6C8A5',[0,1,0]);
   fin([-.056,-.019,sign*.047],[-.076-.018*stroke,-.033-.018*stroke,sign*.074],[-.0885-.012*stroke,-.061-.030*stroke,sign*.095],[-.106-.013*stroke,-.061-.037*stroke,sign*.090],.023,.006,'#93B99C',[0,1,0]);
  }
  limb([-.088,-.009,0],[-.098,-.012,0],[-.108,-.017,0],[-.117,-.014,0],.009,shell,6);eye=[.114,.012,.024];break;
 }
 case 'seahorse':{
  // Small rounded head above one uninterrupted S silhouette and a soft coil.
  const gold='#E3B681',honey='#EAC69D';
  const back=path([.025,.092,0],[-.035,.067,0],[-.014,-.007,0],[.010,-.024,0],12);
  const low=path(back.at(-1),[.014,-.055,0],[-.005,-.091,.002],[-.036,-.108,.004],8);
  const curl=Array.from({length:25},(_,i)=>{
   const t=i/24,a=-Math.PI/2-t*TAU*(.77+.068*q),r=.042*(1-.66*t);
   return [-.036+r*Math.cos(a)+q*.004*t,-.066+r*Math.sin(a),.004];
  });
  const pts=[...back,...low.slice(1,-1),...curl];
  const radius=pts.map((_,i)=>i<=12
     ? .018+.019*Math.sin((i/12)*Math.PI*.84)
     : i<20?.027-.002*(i-12):Math.max(.002,.013*(1-(i-20)/26)));
  tube(pts,radius,gold,14);
  body(.026,.082,0,.040,.034,.031,(x,y)=>y<-.3?'#F0CAA1':gold,{n:22,m:20,plump:.09});
  tube([[.045,.076,0],[.058,.068,0],[.072,.065,0],[.080,.065,0],[.084,.065,0]],
       [.024,.019,.012,.009,.003],honey,12);
  // Rounded, swept-back coronet and a broad translucent-looking dorsal fin.
  // Three soft peaks make the coronet visible in silhouette, even at icon size.
  fin([.025,.103,0],[.027,.130,0],[.012,.141,0],[.005,.143,0],.013,.010,'#D3A06C',[0,0,1],12);
  fin([.011,.105,0],[.001,.133,0],[-.018,.151,0],[-.022,.146,0],.014,.010,'#D3A06C',[0,0,1],12);
  fin([-.003,.100,0],[-.013,.118,0],[-.031,.132,0],[-.043,.127,0],.013,.009,'#D3A06C',[0,0,1],12);
  fin([-.033,.090,0],[-.055,.080,0],[-.057,.053,0],[-.039,.026,0],.013,.007,'#D5AA78');
  fin([-.023,.025,0],[-.080,.030,q*.025],[-.071,-.036,q*.035],[-.021,-.033,0],.026,.006,'#EBC59A',[0,0,1],13);
  for(const side of [-1,1])fin([.012,.056,side*.015],[.002,.047,side*.034],[-.019,.039,side*.040],[-.026,.040,side*.034],.008,.003,'#EAC69D',[0,0,1],8);
  eye=[.041,.092,.027];break;
 }
 case 'ray':{
  const base='#9ECAC7';
  // Each wing has a rounded continuous loft with a softly flapping span.
  for(const sign of [-1,1])fin([.089,.002,sign*.012],[.043,.014,sign*.060],[-.014,.018+q*.054,sign*.126],[-.060,.006+q*.088,sign*.162],.062,.008,base,[0,1,0],17);
  for(const sign of [-1,1])fin([.073,-.006,sign*.025],[.087,.000,sign*.036],[.097,.012,sign*.040],[.113,.015,sign*.034],.011,.005,'#B0D4CF',[0,1,0]);
  body(.025,.001,0,.094,.030,.060,(x,y)=>y<-.2?'#D4E6E0':base,{n:18,m:18,plump:.1});
  limb([-.064,0,0],[-.108,-.001,q*.009],[-.146,.014,q*.028],[-.209,.019,q*.044],.010,'#85B5B2',14);
  eye=[.064,.025,.037];break;
 }
 case 'starfish':{
  const base='#E5A186';body(0,0,0,.050,.047,.022,base,{n:15,m:19});
  for(let i=0;i<5;i++){const a=i*TAU/5+Math.PI/2,dx=Math.cos(a),dy=Math.sin(a),w=q*.027*Math.sin(a);
   limb([dx*.019,dy*.019,0],[dx*.054,dy*.054,w],[dx*.088,dy*.088,w],[dx*.112,dy*.112,w*1.36],.029,base,12);
   if(detail)for(let j=0;j<3;j++){const t=.025+j*.023;body(dx*t,dy*t,.024-j*.004,.0068-j*.001,.0068-j*.001,.0045,'#F0BEA4',{n:6,m:7});}}
  break;
 }
 case 'nudibranch':{
  // Rabbit-like paired rhinophores up front and a short, petal-like gill at the rear.
  const shell='#E6AFCA',cream='#F3D5DF',violet='#AE7EAA';
  body(-.010,-.018,0,.104,.026,.049,cream,{n:22,m:18});
  body(.005,.010,0,.098,.038,.046,(x,y)=>y<-.23?'#F1C6D8':shell,{n:22,m:20,plump:.12});
  body(.058,.023,0,.045,.032,.036,'#E9B6CB',{n:17,m:18});
  for(const side of [-1,1]){
   const z=side*.026,d=(side<0?-.025:.012)+q*side*.006;
   fin([.060+d,.036,z],[.063+d,.073,z*1.15],[.044+d,.103+q*.012,z*1.3],[.034+d,.110+q*.013,z*1.29],.013,.010,violet,[0,0,1],14);
   fin([.056+d,.045,z+.007],[.061+d,.071,z*1.15+.008],[.048+d,.096+q*.012,z*1.3+.008],[.040+d,.100+q*.012,z*1.28+.007],.006,.004,'#F1CADA',[0,0,1],10);
   fin([-.067,.027,0],[-.079,.051,side*.014],[-.099,.062,side*.027],[-.104,.064+q*.013,side*.029],.012,.007,'#D59DBB',[0,0,1],11);
  }
  fin([-.069,.030,0],[-.078,.061,0],[-.093,.073+q*.013,0],[-.097,.077+q*.013,0],.012,.008,'#E6ABC8',[0,0,1],12);
  eye=[.078,.031,.030];break;
 }
 case 'squid':{
  const base='#B6A5D2';body(-.024,.012,0,.091,.042,.039,(x,y)=>y<-.24?'#DDD1E7':base,{n:21,m:19,plump:.34});
  body(.063,0,0,.042,.035,.032,'#D1C0E3',{n:14,m:16});
  for(const sign of [-1,1])fin([-.035,.010,sign*.011],[-.062,.015,sign*.045],[-.100,.011+q*.034,sign*.057],[-.106,.003,sign*.015],.028,.005,'#AD9CCD',[0,1,0],13);
  for(let i=0;i<8;i++){const a=i*TAU/8,y=.022*Math.cos(a),z=.022*Math.sin(a),l=i%4===0?.095:.057;
   limb([.083,y,z],[.109,y*1.2,z*1.2],[.10+l*(.5+.10*q),y*(1.6+.55*q),z*(1.8+.50*q)],[.095+l*(1+.13*q),y*(1.3+.65*q),z*(1.5+.62*q)],.0085,'#D2BDE2',9);}
  eye=[.081,.011,.026];break;
 }
 case 'sponge':{
  // A piece of sponge, not a dressed character: very soft corners and recessed pores.
  const half=[.040,.079,.062],radius=.014;
  const pores=[
   [[-.047,-.032,.013],[-.046,.021,.011],[-.014,.004,.015],[.024,-.025,.015],[.041,.028,.013],[.011,.034,.008],[-.006,-.036,.006],[.057,-.004,.007]],
   [[-.029,-.022,.014],[.028,.022,.013],[.051,-.027,.010],[-.048,.025,.009],[.005,.004,.012]]
  ];
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const pore=(y,z,list)=>list.reduce((max,[cy,cz,r])=>Math.max(max,Math.max(0,1-Math.hypot(y-cy,z-cz)/r)**.72),0);
  function point(axis,sign,u,v){
   const k=(axis+1)%3,l=(axis+2)%3,raw=[0,0,0];
   raw[axis]=sign*half[axis];raw[k]=u*half[k];raw[l]=v*half[l];
   const box=raw.map((w,i)=>clamp(w,-half[i]+radius,half[i]-radius));
   const n=norm(sub(raw,box)),pt=add(box,mul(n,radius));
   if(axis===0)pt[0]-=sign*.007*pore(raw[1],raw[2],pores[sign>0?0:1]);
   const edge=Math.abs(pt[1]/half[1])**5+Math.abs(pt[2]/half[2])**5;
   pt[0]+=.0015*edge*Math.sin(pt[1]*160+pt[2]*110);
   return {pt,n};
  }
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
   const n=axis===0?(detail?34:23):(detail?12:8);
   for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const u=2*i/n-1,v=2*j/n-1,U=u+2/n,V=v+2/n;
    const corners=[point(axis,sign,u,v),point(axis,sign,U,v),point(axis,sign,U,V),point(axis,sign,u,V)];
    const d=axis===0?pore((u+U)/2*half[1],(v+V)/2*half[2],pores[sign>0?0:1]):0;
    const hue=d>.52?'#C9A337':d>.20?'#DFB943':d>.055?'#EBC44D':axis===0?'#F6D564':'#EBC652';
    face(corners.map(o=>o.pt),hue,corners[0].n);
   }
  }
  break;
 }
 default:return null;
 }
 const result={faces,eye};if(cache.size>=24)cache.delete(cache.keys().next().value);cache.set(key,result);return result;
}
const isMarineKind=id=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(M,id);
module.exports={marineMesh,motionFor,creatureMotion,isMarineKind};
