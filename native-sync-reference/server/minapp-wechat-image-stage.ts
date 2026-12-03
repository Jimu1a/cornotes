import { createHash } from 'crypto';
import { minappWechatMessage } from './minapp-wechat-event';
import { wechatBinding, type Account, type BindingTransaction } from './minapp-wechat-binding';
import type { VerifiedSession } from './minapp-wechat-account-route';

type ImageMime = 'image/jpeg' | 'image/png';
type StageRow = { key: string; account: Account; blob: string; mime: ImageMime; size: number; expiresAt: number };
export interface ImageTransaction extends BindingTransaction {
  findImage(key: string): Promise<StageRow | null>;
  insertImage(row: StageRow): Promise<void>; // unique key across all owners in this scope
  listImages(account: Account, limit: number): Promise<StageRow[]>;
}
export interface ImageStore {
  atomic<T>(scope: string, operation: (tx:ImageTransaction)=>Promise<T>): Promise<T>;
}
export interface TrustedWechatMedia {
  // App credential and endpoint are deployment-owned. No URLs or redirects from
  // the event are accepted. Adapter must enforce network deadline and cancel.
  fetchByMediaId(mediaId:string): Promise<AsyncIterable<Uint8Array>>;
}
export interface PrivateImageBlobs {
  // A new unique immutable opaque object each time; private ACL, no URLs.
  // Delete unconditionally after expiresAt even if no cleanup call reaches it.
  put(scope:string, input: {bytes:Buffer; mime:ImageMime; expiresAt:number}): Promise<string>;
  get(scope:string, blob:string, maxBytes:number): Promise<Uint8Array | null>;
  remove(scope:string, blob:string): Promise<void>;
}
export const MAX_IMAGE_BYTES=5*1024*1024;
const STAGE_TTL_MS=60*60*1000;
const KEY=/^[a-f0-9]{64}$/;
type ImageState='ignored'|'waiting_binding'|'older_than_binding'|'duplicate'|'staged'|'binding_changed';

function object(value:unknown): Record<string,unknown> | undefined {
  return typeof value==='object' && value!==null && !Array.isArray(value)?value as Record<string,unknown>:undefined;
}
function identity(value:unknown) {
  if(typeof value!=='string' || value.length<1 || value.length>128 || /[^A-Za-z0-9_-]/.test(value)) {
    throw Error('Invalid authenticated identity');
  }
  return value;
}
function imageMime(data:Buffer):ImageMime {
  // Narrow raster allowlist: sniff basic container signatures, not untrusted
  // HTTP headers or filename. Deployment still needs real bounded decoding.
  if(data.length>=20 && data[0]===255 && data[1]===216 && data[2]===255 &&
    data[data.length-2]===255 && data[data.length-1]===217) return 'image/jpeg';
  if(data.length>=45 && data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) &&
    data.toString('ascii',12,16)==='IHDR' &&
    data.toString('ascii',data.length-8,data.length-4)==='IEND') return 'image/png';
  throw Error('Unsupported or invalid image');
}
async function boundedBytes(stream:AsyncIterable<Uint8Array>) {
  const chunks:Buffer[]=[];
  let total=0, count=0;
  for await (const chunk of stream) {
    // Limit both object overhead and bytes; always leave the iterator on error.
    if (!(chunk instanceof Uint8Array) || ++count>8192 || chunk.byteLength>MAX_IMAGE_BYTES-total) {
      throw Error('Image exceeds staging limit');
    }
    if (chunk.byteLength) chunks.push(Buffer.from(chunk));
    total+=chunk.byteLength;
  }
  const bytes=Buffer.concat(chunks,total);
  return {bytes,mime:imageMime(bytes)};
}
function wechatCreated(value:unknown):number {
  const sec=typeof value==='string' && /^\d{1,12}$/.test(value) ? Number(value) : value;
  if (typeof sec!=='number'|| !Number.isSafeInteger(sec) || sec<1 || !Number.isSafeInteger(sec*1000)) {
    throw Error('Invalid WeChat timestamp');
  }
  return sec*1000;
}

export function wechatImageStage(store:ImageStore, blobs:PrivateImageBlobs, media:TrustedWechatMedia, config:{
  scope:string; secret:Buffer; triggerEventType:string; appId:string; now?:()=>number;
}, verifySession:()=>Promise<VerifiedSession|null>) {
  const scope=identity(config.scope);
  const bind=wechatBinding(store,config);
  const now=()=>{
    const s=(config.now??Date.now)();
    if (!Number.isSafeInteger(s)||s<0||!Number.isSafeInteger(s+STAGE_TTL_MS))throw Error('Invalid clock');
    return s;
  };
  const account=async()=>identity((await verifySession())?.account);
  function visible(row:StageRow) {return {key:row.key,mime:row.mime,expiresAt:row.expiresAt};}
  async function cleanup(blob:string) {
    // TTL is the bounded backstop when storage deletion is temporarily unavailable.
    try { await blobs.remove(scope,blob); } catch { /* do not expose credentials or handles */ }
  }

  return {
    async receive(event:unknown):Promise<{status:ImageState}> {
      const data=object(object(event)?.data);
      if (data?.subject!=='WeChatMessage'||!object(data.payload))throw Error('Unsupported WeChat trigger envelope');
      const message=minappWechatMessage(event,config.triggerEventType,config.appId);
      if (message.MsgType!=='image')return {status:'ignored'};
      const sender=identity(message.FromUserName);
      const mediaId=identity(message.MediaId);
      const msgId=message.MsgId;
      if (typeof msgId!=='string'|| !/^\d{1,24}$/.test(msgId)) throw Error('Invalid message ID');
      const createdAt=wechatCreated(message.CreateTime);
      if (createdAt>now()+5*60*1000)throw Error('Invalid WeChat timestamp');
      const key=createHash('sha256').update(JSON.stringify([config.appId,sender,msgId])).digest('hex');
      const before=await store.atomic(scope, async tx=>{
        const link=await bind.linkInTransaction(sender,tx);
        if (!link || typeof link.revision!=='string' || !/^[a-f0-9]{32}$/.test(link.revision)) return {status:'waiting_binding' as const};
        if (createdAt<=link.createdAt) return {status:'older_than_binding' as const};
        if (await tx.findImage(key)) return {status:'duplicate' as const};
        return {revision:link.revision, owner:link.account};
      });
      if ('status' in before && before.status)return {status:before.status};

      // External media fetch and object write must not run inside a database transaction.
      const content=await boundedBytes(await media.fetchByMediaId(mediaId));
      const expiresAt=now()+STAGE_TTL_MS;
      const blob=identity(await blobs.put(scope,{...content,expiresAt}));
      let result:ImageState;
      try {
        result=await store.atomic(scope,async tx=>{
          const link=await bind.linkInTransaction(sender,tx);
          if (!link || link.revision!==before.revision || link.account!==before.owner) return 'binding_changed';
          if (await tx.findImage(key)) return 'duplicate';
          await tx.insertImage({key,account:link.account,blob,mime:content.mime,size:content.bytes.byteLength,expiresAt});
          return 'staged';
        });
      } catch {
        // Commit acknowledgment may have failed after the metadata became durable.
        // Never delete a possibly referenced object. Check authoritative metadata,
        // or leave it to the private TTL when the database cannot be reached.
        let recovered:StageRow|null|undefined;
        try { recovered=await store.atomic(scope,tx=>tx.findImage(key)); } catch {/* TTL handles uncertainty */}
        if (recovered?.blob===blob) return {status:'staged'};
        if (recovered!==undefined)await cleanup(blob);
        throw Error('Image staging write not confirmed');
      }
      if (result!=='staged')await cleanup(blob);
      return {status:result};
    },
    async list() {
      const current=await account();
      return store.atomic(scope,async tx=>{
        const rows=await tx.listImages(current,50);
        if (!Array.isArray(rows)||rows.length>50||rows.some(row=>row.account!==current))throw Error('Unscoped image query');
        return rows.filter(row=>row.expiresAt>now()).map(visible);
      });
    },
    async read(key:unknown):Promise<{mime:ImageMime;bytes:Buffer}|null> {
      const current=await account();
      if(typeof key!=='string'||key.length!==64||!KEY.test(key))return null;
      const row=await store.atomic(scope,tx=>tx.findImage(key));
      if(!row || row.account!==current || row.expiresAt<=now() || !Number.isSafeInteger(row.size) ||
        row.size<1 || row.size>MAX_IMAGE_BYTES) return null;
      const data=await blobs.get(scope,row.blob,row.size);
      if(!data || data.byteLength>MAX_IMAGE_BYTES || data.byteLength!==row.size || row.expiresAt<=now() ||
        await account()!==current) return null;
      const bytes=Buffer.from(data);
      return imageMime(bytes)===row.mime?{mime:row.mime,bytes}:null;
    },
  };
}
