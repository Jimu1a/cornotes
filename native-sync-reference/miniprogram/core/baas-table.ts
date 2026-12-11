import type { BaasChange, BaasChangeTransport } from './baas-outbox';

type Row = { created_by?: number|string; operation_id?: string; entity_id?: string; kind?: string; action?: string; body?: string; read_perm?:string[]; write_perm?:string[]; part_key?: string; payload?: string };
type Query = { compare(field: string, operator: '=', value: string | number): void; in?(field: string, values: string[]): void };
type RecordWriter = { set(fields: Record<string,string>): RecordWriter; save(): Promise<{data:Row}> };
type Table = {
  setQuery(query:Query):Table;
  limit(n:number):Table;
  offset(n:number):Table;
  orderBy(...keys:string[]):Table;
  find():Promise<{data:{objects:Row[];meta?:{next?:unknown}}}>;
  create():RecordWriter;
};
export type BaasTables = { Query:new()=>Query; TableObject:new(name:string|number)=>Table };

function canSend(value:unknown, field='', depth=0): boolean {
  if(depth>40)return false;
  if(typeof value==='string'){
    if(!['src','cover','avatar'].includes(field))return true;
    // Local paths, data/blob URLs and unverified hosted private uploads must
    // not be replicated as if they were portable private attachments.
    return value==='' || /^https?:\/\//i.test(value) && !/ifanrusercontent\.com|cloud\.minapp\.com/i.test(value)
      || field==='avatar' && /^\/assets\/v30-profile\/[a-z-]+\.png$/.test(value);
  }
  if(Array.isArray(value))return value.every(item=>canSend(item,field,depth+1));
  if(value&&typeof value==='object')return Object.entries(value).every(([key,item])=>canSend(item,key,depth+1));
  return true;
}

export function baasTable(sdk:BaasTables, name:string|number, verifyAcl=false): BaasChangeTransport & {history(accountId:number):Promise<BaasChange[]>} {
  if(typeof name==='string'?!/^[a-z][a-z0-9_]{2,63}$/i.test(name):!Number.isSafeInteger(name)||name<1)throw Error('缺少知晓云同步表');
  const isOwner=(row:Row,owner:number)=>row?.created_by===owner || (typeof row?.created_by==='string'&&String(owner)===row.created_by);
  function assertOwnerOnly(row:Row, owner:number){
    if(!verifyAcl)return;
    const valid=(p?:string[])=>Array.isArray(p)&&p.length===1&&(p[0]==='user:{created_by}'||p[0]==='user:'+owner);
    if(!valid(row.read_perm)||!valid(row.write_perm))throw Error('未确认同步表行权限仅限创建者');
  }
  return {
    async history(accountId){
      const result:BaasChange[]=[], ids=new Set<string>();
      for(let offset=0;offset<10000;offset+=100){
        const query=new sdk.Query();
        query.compare('created_by','=',accountId);
        const {data}=await new sdk.TableObject(name).setQuery(query).orderBy('created_at','id').limit(100).offset(offset).find();
        if(!Array.isArray(data?.objects)||data.objects.length>100)throw Error('知晓云同步表结果不完整');
        for(const row of data.objects){
          if(!isOwner(row,accountId)||!row.operation_id||!row.entity_id||ids.has(row.operation_id)||
             !['note','group','membership','profile','preference'].includes(row.kind||'')||
             !['put','delete'].includes(row.action||'')||typeof row.body!=='string')throw Error('知晓云同步记录归属或格式异常');
          ids.add(row.operation_id);
          assertOwnerOnly(row,accountId);
          const body:unknown=JSON.parse(row.body);
          if(!canSend(body))throw Error('云端媒体格式未验证');
          result.push({operationId:row.operation_id,entityId:row.entity_id,kind:row.kind as BaasChange['kind'],action:row.action as BaasChange['action'],body});
        }
        if(!data.meta?.next&&data.objects.length<100)return result;
        if(!data.objects.length)throw Error('知晓云同步分页异常');
      }
      throw Error('云端记录过多，未覆盖本机数据');
    },
    async append(op:BaasChange, accountId:number){
      if(op.action==='put'&&!canSend(op.body))throw Error('私有媒体访问尚未验证，本机原件不会上传到公开储存');
      const fields={operation_id:op.operationId,entity_id:op.entityId,kind:op.kind,action:op.action,body:JSON.stringify(op.action==='delete'?null:op.body??null)};
      const check=(row:Row)=>{
        if(!isOwner(row,accountId)||row.operation_id!==fields.operation_id||row.entity_id!==fields.entity_id||row.kind!==fields.kind||row.action!==fields.action||row.body!==fields.body) {
          throw Error('同步记录归属或操作内容不一致');
        }
        assertOwnerOnly(row,accountId);
        return {operationId:fields.operation_id,createdBy:accountId};
      };
      const lookup=async()=>{
        const query=new sdk.Query();
        // operation_id is unique. Avoid sending an AND filter over the SDK's
        // built-in owner field in this lookup. Owner and ACL are still checked
        // before any data can be accepted, and the backend ACL remains required.
        query.compare('operation_id','=',op.operationId);
        const {data:{objects}}=await new sdk.TableObject(name).setQuery(query).limit(2).find();
        if(!Array.isArray(objects)||objects.length>1)throw Error('同步表需要唯一操作编号');
        return objects[0]?check(objects[0]):null;
      };
      const existing=await lookup();
      if(existing)return existing;
      try {
        // Do not set created_by, row permissions or a client-supplied owner.
        const result=await new sdk.TableObject(name).create().set(fields).save();
        return check(result.data);
      }catch(error){
        // Timeout or unique-index race: only accept an exact prior write.
        const prior=await lookup().catch(()=>null);
        if(prior)return prior;
        throw error;
      }
    },
  };
}
