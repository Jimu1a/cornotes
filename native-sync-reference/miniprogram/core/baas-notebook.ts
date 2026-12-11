import type { BaasChange } from './baas-outbox';
import { clone, officialAttachmentId, uid, withDefaultGroups, type Notebook, type Note, type Group, type Membership } from './model';

const memberKey = (m:Membership) => JSON.stringify([m.groupId,m.noteId,m.blockId||'']);
const journalOfficialId = /^oa-[a-f0-9]{64}$/;
const eligibleNote = (n:Note) => (n.source==='mini' ||
  (n.source==='official' && journalOfficialId.test(n.id))) && n.blocks.every(b =>
  [b.src,b.cover].every(v=>!v || /^https?:\/\//i.test(v)&&!/ifanrusercontent\.com|cloud\.minapp\.com/i.test(v)) &&
  (b.attachmentId === undefined || (n.source === 'official' && typeof b.attachmentId === 'string' &&
    officialAttachmentId.test(b.attachmentId) && b.attachmentId === n.id + '-media' &&
    (b.kind === 'image' || b.kind === 'video') && !b.src && !b.cover)));
function diff<T>(previous:T[],next:T[],kind:BaasChange['kind'],id:(item:T)=>string):BaasChange[] {
  const before=new Map(previous.map(item=>[id(item),item]));
  const current=new Map(next.map(item=>[id(item),item]));
  const result:BaasChange[]=[];
  for(const [key,value] of current)if(JSON.stringify(before.get(key))!==JSON.stringify(value)) {
    result.push({operationId:uid('sync'),entityId:key,kind,action:'put',body:clone(value)});
  }
  for(const key of before.keys())if(!current.has(key))result.push({operationId:uid('sync'),entityId:key,kind,action:'delete'});
  return result;
}
export function notebookChanges(before:Notebook,after:Notebook):BaasChange[] {
  const oldNotes=before.notes.filter(eligibleNote),newNotes=after.notes.filter(eligibleNote);
  const oldIds=new Set(oldNotes.map(n=>n.id)),newIds=new Set(newNotes.map(n=>n.id));
  const becamePrivate=new Set(after.notes.filter(n=>!eligibleNote(n)).map(n=>n.id));
  return [
    ...diff(before.groups,after.groups,'group',g=>g.id),
    ...diff(oldNotes,newNotes,'note',n=>n.id).filter(o=>!becamePrivate.has(o.entityId)),
    ...diff(before.memberships.filter(m=>oldIds.has(m.noteId)&&!becamePrivate.has(m.noteId)),after.memberships.filter(m=>newIds.has(m.noteId)),'membership',memberKey),
  ];
}
const isObject = (v:unknown):v is Record<string,unknown> => !!v&&typeof v==='object'&&!Array.isArray(v);
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
const kinds=['text','image','link','video'];
function validNote(v:unknown,id:string):v is Note {
  return isObject(v)&&v.id===id&&(v.source==='mini'||(v.source==='official'&&journalOfficialId.test(id)))&&typeof v.title==='string'&&strings(v.originals)&&
    (v.tags===undefined||strings(v.tags))&&typeof v.createdAt==='number'&&Number.isFinite(v.createdAt)&&typeof v.updatedAt==='number'&&Number.isFinite(v.updatedAt)&&
    Array.isArray(v.blocks)&&v.blocks.length>0&&v.blocks.every(b=>isObject(b)&&typeof b.id==='string'&&kinds.includes(String(b.kind))&&
      ['text','url','src','cover','caption'].every(k=>typeof b[k]==='string'))&&eligibleNote(v as unknown as Note);
}
export function combineSyncHistory(legacy: BaasChange[], active: BaasChange[]): BaasChange[] {
  const previous = new Map(legacy.map(change => [change.operationId, change]));
  const newOperations = active.filter(change => {
    const prior = previous.get(change.operationId);
    if (!prior) return true;
    if (prior.entityId !== change.entityId || prior.kind !== change.kind || prior.action !== change.action ||
        JSON.stringify(prior.body) !== JSON.stringify(change.body)) {
      throw Error('新旧同步表的同一条操作内容不一致，本机记录已保留');
    }
    return false;
  });
  return [...legacy, ...newOperations];
}

export function replayNotebook(base:Notebook,ops:BaasChange[],pending:BaasChange[]):Notebook {
  const current=clone(base);
  const notes=new Map(current.notes.map(n=>[n.id,n]));
  const privateNotes=new Set(current.notes.filter(n=>!eligibleNote(n)).map(n=>n.id));
  const groups=new Map(current.groups.map(g=>[g.id,g]));
  const memberships=new Map(current.memberships.map(m=>[memberKey(m),m]));
  const held=new Set(pending.map(op=>op.kind+'\u0000'+op.entityId));
  for(const op of ops){
    if(held.has(op.kind+'\u0000'+op.entityId))continue;
    const {entityId:id,body}=op, remove=op.action==='delete';
    if(op.kind==='note'&&!privateNotes.has(id)){
      if(remove)notes.delete(id);
      else if(validNote(body,id))notes.set(id,clone(body));
      else throw Error('云端记录格式不正确，本机数据未改动');
    }else if(op.kind==='group'){
      if(remove)groups.delete(id);
      else if(isObject(body)&&body.id===id&&typeof body.name==='string'&&[...kinds,'mixed'].includes(String(body.kind)))groups.set(id,clone(body as Group));
      else throw Error('云端分组格式不正确，本机数据未改动');
    }else if(op.kind==='membership'){
      if(remove)memberships.delete(id);
      else if(isObject(body)&&typeof body.groupId==='string'&&typeof body.noteId==='string'&&(body.blockId===undefined||typeof body.blockId==='string')&&memberKey(body as Membership)===id)memberships.set(id,clone(body as Membership));
      else throw Error('云端分组归属格式不正确，本机数据未改动');
    }
  }
  const result = withDefaultGroups({ ...current, notes: Array.from(notes.values()), groups: Array.from(groups.values()) });
  const groupIds = new Set(result.groups.map(group => group.id));
  result.memberships = Array.from(memberships.values()).filter(member => {
    const note = notes.get(member.noteId);
    return note && groupIds.has(member.groupId) && (!member.blockId || note.blocks.some(block => block.id === member.blockId));
  });
  return result;
}
