import { minappWechatMessage } from './minapp-wechat-event';
import { minappWechatInbox, type PrivateInbox } from './minapp-wechat-inbox';
import { parseBindCommand, wechatBinding, type Account, type BindingTransaction } from './minapp-wechat-binding';

type InboxRow = Parameters<PrivateInbox['insert']>[0];
type OwnedRow = InboxRow & {account: Account};

export interface OwnedTransaction extends BindingTransaction {
  insertOwned(row: OwnedRow): Promise<void>; // unique message_key for the whole scope, not per owner
  findOwned(key: string): Promise<OwnedRow | null>;
  listOwned(account: Account, limit: number): Promise<OwnedRow[]>; // account filter must be enforced during query
}
export interface OwnedStore {
  // Shared serializable transaction for links and owned rows, not parallel stores.
  atomic<T>(scope: string, operation: (tx: OwnedTransaction)=>Promise<T>): Promise<T>;
}
export type VerifiedSession = { account: Account }; // supplied by the session verifier, never event payload
type State = 'bound' | 'unavailable' | 'waiting_binding' | 'older_than_binding' | 'queued' | 'duplicate' | 'ignored';

function object(value: unknown): Record<string,unknown> | undefined {
  return typeof value==='object' && value!==null && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
}
function identity(value: unknown): string {
  if(typeof value!=='string' || value.length<1 || value.length>128 || /[^A-Za-z0-9_-]/.test(value)) {
    throw Error('Invalid authenticated identity');
  }
  return value;
}
function creationMs(value: unknown) {
  const num=typeof value==='string' && /^\d{1,12}$/.test(value) ? Number(value) : value;
  if (typeof num!=='number' || !Number.isSafeInteger(num) || num<=0 || !Number.isSafeInteger(1000*num)) {
    throw Error('Invalid WeChat timestamp');
  }
  return 1000*num;
}
function visibleContent(row: InboxRow) {
  // This bounded reader deliberately returns text only; raw payload contains
  // account/sender metadata and media references that are not public URLs.
  const text=object(JSON.parse(row.body))?.Content;
  if (row.msg_type!=='text' || typeof text!=='string' || parseBindCommand(text)) return null;
  return {key:row.message_key, text};
}

/** Local, production-agnostic contract; no SDK adapter or cloud endpoint. */
export function wechatAccountRoute(store: OwnedStore, config: {
  scope:string; secret:Buffer; triggerEventType:string; appId:string; now?:()=>number;
}, verifySession: ()=>Promise<VerifiedSession | null>) {
  const scope=identity(config.scope);
  const bind=wechatBinding(store,config);
  const account=async()=>identity((await verifySession())?.account);
  return {
    async issue() { return bind.issue(await account()); },
    async status() {
      const current=await account();
      return store.atomic(scope, async tx => ({bound:Boolean(await tx.linkByAccount(current))}));
    },
    async unlink() {
      await bind.revoke(await account());
      return {status:'unbound' as const};
    },
    async listText() {
      const current=await account();
      return store.atomic(scope, async tx => {
        const rows=await tx.listOwned(current,50);
        if (!Array.isArray(rows) || rows.length>50 || rows.some(row=>row.account!==current)) {
          throw Error('Provider returned an unscoped inbox result');
        }
        return rows.map(visibleContent).filter((value):value is NonNullable<typeof value> => value!==null);
      });
    },
    async receive(event:unknown):Promise<{status:State}> {
      // This adapter is V2-only; other trigger kinds and flat payloads do not qualify.
      const data=object(object(event)?.data);
      if (data?.subject!=='WeChatMessage' || !object(data.payload)) throw Error('Unsupported WeChat trigger envelope');
      const message=minappWechatMessage(event,config.triggerEventType,config.appId);
      if (message.MsgType==='event') return {status:'ignored'};
      const sender=identity(message.FromUserName);
      const isText=message.MsgType==='text';
      const text=message.Content;
      // Do not write controls to either inbox. Fail closed even for a malformed
      // command-shaped text, so a typo cannot publish part of a binding code.
      if (isText && typeof text==='string' && /^\s*绑定(?:\s|$)/u.test(text)) {
        if (!parseBindCommand(text)) return {status:'unavailable'};
        const status=await bind.redeem(sender,text);
        return {status:status==='bound'?'bound':'unavailable'};
      }
      if (!isText || typeof text!=='string' || text.length===0) return {status:'ignored'};
      const createdAt=creationMs(message.CreateTime);
      const now=(config.now??Date.now)();
      if (!Number.isSafeInteger(now) || now<0 || createdAt>now+5*60*1000) throw Error('Invalid WeChat event time');
      return store.atomic(scope, async tx => {
        const link=await bind.linkInTransaction(sender,tx);
        if (!link) return {status:'waiting_binding'};
        // WeChat time is quantized to seconds. If uncertain (same second), do
        // not assign a message to a newly bound account based on receive time.
        if (createdAt<=link.createdAt) return {status:'older_than_binding'};

        let foreignDuplicate=false;
        const inbox:PrivateInbox={
          async insert(row) {
            const previous=await tx.findOwned(row.message_key);
            if (previous && previous.account!==link.account) { foreignDuplicate=true; return; }
            await tx.insertOwned({...row,account:link.account});
          },
          async find(key) {
            const row=await tx.findOwned(key);
            return row?.account===link.account ? row : null;
          },
        };
        const result=await minappWechatInbox({appId:config.appId,triggerEventType:config.triggerEventType,inbox})(event);
        // Keep dedupe across links so later rebinds never transfer a note.
        return foreignDuplicate ? {status:'duplicate'} : result;
      });
    },
  };
}
