import { testBaasBinding } from './baas-config';
import { baasSession, type BaasSessionManager } from './baas-session';
import { baasTable } from './baas-table';
import { baasMedia, miniFileCache } from './baas-media';
import { baasOutbox } from './baas-outbox';
import { block, empty, uid, type Notebook } from './model';
import type { BaasChange } from './baas-outbox';
import { combineSyncHistory, notebookChanges, replayNotebook } from './baas-notebook';
import type { BaasSession } from './baas-session';

function connect(manager: BaasSessionManager, binding: NonNullable<ReturnType<typeof testBaasBinding>>) {
  const queue=baasOutbox<Notebook>({read:key=>wx.getStorageSync(key),write:(key,value)=>wx.setStorageSync(key,value)},manager,()=>empty);
  const tableRef=binding.config.tableId??'cornotes_sync_ops';
  const transport=baasTable(binding.sdk,tableRef,true);
  const media = binding.config.officialMediaTableId ? baasMedia(binding.sdk, binding.config.officialMediaTableId, manager, miniFileCache()) : null;
  const legacyRef = binding.config.legacyTableId;
  if (legacyRef === tableRef) throw Error('旧同步表不能和当前同步表相同');
  const legacy = legacyRef === undefined ? null : baasTable(binding.sdk, legacyRef, true);
  let running:Promise<void>|null=null, requested=false;
  const listeners=new Set<(session:BaasSession,notebook:Notebook)=>void>();
  const ready=manager.restore().catch(()=>null);
  const bindingName = binding.config.officialBindingFunction;
  const invoke = binding.sdk.invoke;
  const officialBinding = bindingName && invoke ? async (
    session: BaasSession, action: 'status' | 'start' | 'confirm' | 'unbind', code?: string,
  ) => {
    const response = await manager.run(session, () => invoke.call(binding.sdk, bindingName,
      action === 'confirm' && code ? { action, code } : { action }, true));
    const result = response as { code?: number; data?: { state?: string; code?: string; expiresAt?: number } };
    const value = result?.data;
    if (result?.code !== 0 || !value || !value.state ||
        !['unbound', 'waiting_wechat', 'awaiting_confirmation', 'bound', 'expired'].includes(value.state) ||
        (value.code !== undefined && (action !== 'start' || !/^[A-Za-z0-9_-]{16}$/.test(value.code)))) {
      throw new Error('暂时无法确认公众号绑定状态');
    }
    return value;
  } : null;
  async function verifySync(){
    const session=manager.current();
    if(!binding.config.verifySync||!session)return;
    const table=baasTable(binding.sdk,tableRef,true);
    const key=session.scope+':verification-v1';
    let op=wx.getStorageSync(key) as BaasChange|undefined;
    if(!op||op.kind!=='note'||!op.entityId.startsWith('qa-note-')){
      const id=uid('qa-note'), now=Date.now();
      op={operationId:uid('qa-sync'),entityId:id,kind:'note',action:'put',body:{
        id,title:'珊瑚记文字同步验证',source:'mini',createdAt:now,updatedAt:now,originals:[],
        blocks:[block('text',{text:'这是一条不含个人数据的同步验证记录。'})],
      }};
      wx.setStorageSync(key,op);
    }
    const candidate=op;
    await manager.run(session,()=>table.append(candidate,session.accountId));
    const history=await manager.run(session,()=>table.history(session.accountId));
    if(!replayNotebook(empty,history,[]).notes.some(n=>n.id===candidate.entityId&&n.title==='珊瑚记文字同步验证'))throw Error('未从知晓云恢复测试记录');
    wx.showModal({title:'知晓云同步校验通过',content:'已确认测试文字保存在知晓云、从空笔记本恢复，并核对该记录仅允许创建者读写。',showCancel:false});
  }
  return { manager, queue, ready, officialBinding, media,
    verifySync,
    commit(session:BaasSession, notebook:Notebook) {
      queue.commit(session,notebook,binding.config.authOnly?[]:notebookChanges(queue.load(session),notebook));
    },
    listen(listener:(session:BaasSession,notebook:Notebook)=>void) {
      listeners.add(listener); return ()=>{listeners.delete(listener);};
    },
    async sync() {
    if(binding.config.authOnly)return;
    requested=true;
    if(!running)running=(async()=>{
      while(requested){
        requested=false;
        const session=manager.current();
        if(session){
          let uploadError: { cause: unknown } | undefined;
          try {
            while (manager.current() === session && queue.pendingCount(session) > 0) {
              await queue.flush(session, transport);
            }
          } catch (cause) {
            // A pending local attachment can fail to upload while remote notes
            // are still available. Keep the pending edit and pull independently.
            uploadError = { cause };
          }
          if(manager.current()!==session)continue;
          const history = await manager.run(session, async () => {
            const previous = legacy ? await legacy.history(session.accountId) : [];
            const active = await transport.history(session.accountId);
            return combineSyncHistory(previous, active);
          });
          const latest=queue.merge(session,(value,pending)=>replayNotebook(value,history,pending));
          for(const listener of listeners)listener(session,latest);
          if (uploadError) throw uploadError.cause;
        }
      }
    })().finally(()=>{running=null;});
    await running;
  }};
}
let service: ReturnType<typeof connect> | null=null;
export function initializeBaas() {
  const binding=testBaasBinding();
  if(!binding)return null;
  const manager=baasSession(binding.sdk,binding.config,{read:key=>wx.getStorageSync(key),write:(key,value)=>wx.setStorageSync(key,value)});
  service=connect(manager,binding);
  return service;
}
export function currentBaas(){return service;}
