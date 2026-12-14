'use strict';
const model_1=require('./model');
const {flatKinds,groupIcon}=require('./presenter');
function colonyItem(note,b) {
    return {record:{id:note.id,title:note.title,updatedAt:note.updatedAt||note.createdAt||0},
        block:{id:b.id,type:b.kind,text:String(b.text||'').slice(0,120),title:b.title||'',note:String(b.caption||'').slice(0,120),url:b.url,src:b.src,cover:b.cover,ratio:b.ratio}};
}
function recentRecords(records){
    const unique=new Map();
    for(const r of records){if(!r.note||!r.blocks.length)continue;if(!unique.has(r.note.id))unique.set(r.note.id,r);}
    return Array.from(unique.values()).sort((a,b)=>(Number(b.note.createdAt)||0)-(Number(a.note.createdAt)||0)||String(a.note.id).localeCompare(String(b.note.id)));
}
function recordPreview(r){
    const blocks=r.blocks,media=blocks.find(b=>b.kind==='image'&&b.src)||blocks.find(b=>b.kind==='video'&&b.cover);
    const chosen=media||blocks.find(b=>b.kind==='text'&&String(b.text||'').trim())||blocks.find(b=>b.kind==='link')||blocks[0];
    const item=colonyItem(r.note,chosen);
    // Images without an actual source and videos without a cover fall back to text.
    if(!media&&(chosen.kind==='image'||chosen.kind==='video')){
        item.block={...item.block,type:'text',src:'',cover:'',text:chosen.caption||chosen.title||model_1.labels[chosen.kind]||'记录'};
    }
    return item;
}
exports.recentRecords=recentRecords;
exports.recordPreview=recordPreview;
function colonyGroups(data,arrival=null,focusId=''){
    const notebook=model_1.withDefaultGroups(data);
    const display=[
        ...model_1.defaultTypeOrder.map(kind=>({id:kind,name:model_1.labels[kind],icon:flatKinds[kind],kind})),
        ...notebook.groups.map((g,index)=>({id:g.id,name:g.name,icon:groupIcon(g,index),kind:g.kind,...require('./reef-appearance').appearance(g)}))
    ];
    const recordsByGroup=new Map(display.map(g=>[g.id,model_1.select(notebook,g.id).records]));
    const all=focusId==='all'||!display.some(g=>g.id===focusId);
    const buckets=new Map(display.map(g=>[g.id,[]]));
    if(all){
        // Keep the original overview's group branches. Assign each note to only
        // one branch; prefer a real custom membership, otherwise its cover type.
        const recent=recentRecords(model_1.select(notebook,'all').records),ids=new Set(recent.map(r=>r.note.id));
        const owners=new Map();
        for(const g of display.filter(g=>notebook.groups.some(x=>x.id===g.id)).sort((a,b)=>a.id.localeCompare(b.id))){
            for(const r of recordsByGroup.get(g.id)){if(ids.has(r.note.id)&&!owners.has(r.note.id))owners.set(r.note.id,g.id);}
        }
        for(const [rank,r] of recent.entries()){
            const item={...recordPreview(r),historyRank:rank},original=r.blocks.find(x=>x.id===item.block.id);
            const id=owners.get(r.note.id)||(original&&buckets.has(original.kind)?original.kind:'text');
            (buckets.get(id)||buckets.values().next().value).push(item);
        }
    }else{
        buckets.set(focusId,recentRecords(recordsByGroup.get(focusId)).map((r,historyRank)=>({...recordPreview(r),historyRank})));
    }
    return display.map(g=>{
        const records=recordsByGroup.get(g.id),items=buckets.get(g.id);
        return {...g,count:records.reduce((n,r)=>n+r.blocks.length,0),recordCount:records.length,representedCount:items.length,items,recentWindow:true};
    });
}
exports.colonyGroups=colonyGroups;
