import type { BaasSession } from '../../core/baas-session';
import type { BindingView, wechatBindingController } from '../../core/wechat-binding-controller';

export type BindingMount = {
  session: { current(): BaasSession | null };
  controller: ReturnType<typeof wechatBindingController>;
};

type Data = {
  available: boolean; signedIn: boolean; status: string; busy: string; code: string;
  left: number; warning: string; confirming: boolean;
};
type PageBody = { setData(data: Data): void };
type Instance = {
  shown: boolean; generation: number; mount: BindingMount | null; owner: BaasSession | null;
  timer?: unknown; confirming: boolean; rendered?: Data;
};
type Dependencies = {
  resolve(): BindingMount | null;
  confirmUnlink(): Promise<boolean>;
  now(): number;
  startTicker(callback: () => void): unknown;
  stopTicker(handle: unknown): void;
};
const blank: Data = {available:false,signedIn:false,status:'unknown',busy:'',code:'',left:0,warning:'',confirming:false};

export function makeBindingPage(deps: Dependencies) {
  const instances = new WeakMap<PageBody, Instance>();
  function get(page: PageBody): Instance {
    let instance = instances.get(page);
    if (!instance) {
      instance = {shown:false,generation:0,mount:null,owner:null,confirming:false};
      instances.set(page,instance);
    }
    return instance;
  }
  function showData(page: PageBody, instance: Instance, data: Data) {
    if (JSON.stringify(data) !== JSON.stringify(instance.rendered)) {
      instance.rendered = data;
      page.setData(data);
    }
  }
  function render(page: PageBody, instance: Instance) {
    if (!instance.shown || !instance.mount) {
      showData(page,instance,{...blank});
      return;
    }
    const current = instance.mount.session.current();
    if (instance.owner !== current) {
      instance.owner = current;
      instance.generation++;
      instance.confirming = false;
      instance.mount.controller.clear();
    }
    const state: BindingView = instance.mount.controller.snapshot();
    const left = state.pending ? Math.max(0, Math.ceil((state.pending.expiresAt-deps.now())/1000)) : 0;
    showData(page,instance,{
      available:true,signedIn:Boolean(current && state.signedIn),status:current?state.status:'unknown',
      busy:state.busy??'',code:current&&left?state.pending?.code??'':'',left:current?left:0,
      warning:current&&state.error?'操作未确认，请刷新后再试。':'',
      confirming:instance.confirming,
    });
  }
  function leave(page: PageBody) {
    const instance=get(page);
    instance.shown=false;
    instance.generation++;
    instance.confirming=false;
    if (instance.timer !== undefined) deps.stopTicker(instance.timer);
    instance.timer=undefined;
    instance.mount?.controller.clear();
    instance.mount=null;
    instance.owner=null;
    // The WXML view model is explicitly cleared, not only the TypeScript controller.
    render(page,instance);
  }
  async function act(page:PageBody, command:'issue'|'refresh'|'unlink') {
    const instance=get(page);
    render(page,instance);
    if (!instance.shown || !instance.mount || !instance.owner || instance.confirming) return;
    const generation=instance.generation, mounted=instance.mount;
    const before=mounted.controller.snapshot();
    if (before.busy || (command==='issue' && before.status==='bound') ||
      (command==='unlink' && before.status!=='bound')) return;
    const pending=mounted.controller[command]();
    render(page,instance);
    await pending;
    if (instance.shown && instance.generation===generation && mounted===instance.mount) render(page,instance);
  }
  return {
    data:{...blank},
    onShow(this:PageBody) {
      leave(this);
      const instance=get(this);
      instance.shown=true;
      instance.mount=deps.resolve();
      render(this,instance);
      if (instance.mount) {
        instance.timer=deps.startTicker(()=>render(this,instance));
        return act(this,'refresh'); // read-only and requires authenticated mount
      }
    },
    onHide(this:PageBody) { leave(this); },
    onUnload(this:PageBody) { leave(this); instances.delete(this); },
    onWechatBindingSessionChanged(this:PageBody) {
      // App calls this synchronously before beginning account changes.
      const instance=get(this);
      instance.generation++;
      instance.confirming=false;
      instance.mount?.controller.clear();
      render(this,instance);
    },
    onIssue(this:PageBody) { return act(this,'issue'); },
    onRefresh(this:PageBody){ return act(this,'refresh'); },
    async onUnlink(this:PageBody) {
      const instance=get(this);
      render(this,instance);
      const mounted=instance.mount, owner=instance.owner;
      if (!instance.shown || !mounted || !owner || instance.confirming ||
        mounted.controller.snapshot().status!=='bound' || mounted.controller.snapshot().busy) return;
      const generation=instance.generation;
      instance.confirming=true;
      render(this,instance);
      let confirmed=false;
      try { confirmed=await deps.confirmUnlink(); } catch { /* leave existing link untouched */ }
      if (!instance.shown || instance.generation!==generation || instance.mount!==mounted) return;
      instance.confirming=false;
      render(this,instance);
      if (confirmed && instance.generation===generation && mounted.session.current()===owner) {
        await act(this,'unlink');
      }
    },
  };
}

declare const Page: (page: ReturnType<typeof makeBindingPage>) => void;
declare const getApp: () => { getWechatBindingMount?: () => BindingMount | null };
declare const wx: {
  showModal(opts: {
    title:string;content:string;confirmText:string;
    success(result:{confirm:boolean}):void;fail():void;
  }):void;
};

// The isolated candidate ships with no app configuration or cloud invocation.
Page(makeBindingPage({
  resolve() { return getApp().getWechatBindingMount?.() ?? null; },
  confirmUnlink: () => new Promise(resolve => wx.showModal({
    title:'解除公众号绑定',content:'解绑后，新发到公众号的消息不再同步到此账户。已收录的记录不会删除。',
    confirmText:'解除绑定',success: result=>resolve(result.confirm),fail:()=>resolve(false),
  })),
  now:Date.now,
  startTicker: callback=>setInterval(callback,1000),
  stopTicker: handle=>clearInterval(handle as ReturnType<typeof setInterval>),
}));
