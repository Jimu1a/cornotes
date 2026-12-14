'use strict';
// Optional per-group appearance. No record or membership IDs are derived from it.
const coralNames={auto:'随内容类型',image:'扇枝珊瑚',video:'柱枝珊瑚',link:'长枝珊瑚',text:'细枝珊瑚',prompt:'星枝珊瑚',inspiration:'自由珊瑚',mixed:'圆冠珊瑚',antler:'鹿角珊瑚',bush:'花簇珊瑚',candelabra:'烛枝珊瑚'};
const marineNames={clown:'小丑鱼',puffer:'河豚',shrimp:'小龙虾',sponge:'海绵',octopus:'小章鱼',whale:'小鲸鱼',jelly:'水母',turtle:'海龟',seahorse:'海马',ray:'小鳐鱼',starfish:'海星',nudibranch:'海兔',squid:'小鱿鱼',dolphin:'小海豚',none:'无生物'};
const valid=(map,v)=>typeof v==='string'&&Object.prototype.hasOwnProperty.call(map,v);
const coralValue=v=>valid(coralNames,v)?v:'auto';
const marineValue=v=>valid(marineNames,v)?v:'clown';
const options=(names,kind)=>Object.keys(names).map(id=>({id,name:names[id],src:'/assets/reef-appearance/'+kind+'-'+id+'.png'}));
function appearance(g={}){return {coralSpecies:coralValue(g.coralSpecies),marineSpecies:marineValue(g.marineSpecies)};}
module.exports={coralValue,marineValue,appearance,coralOptions:options(coralNames,'coral'),marineOptions:options(marineNames,'marine')};
