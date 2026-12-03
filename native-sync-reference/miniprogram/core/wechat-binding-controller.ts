import type { BaasSession } from './baas-session';

type Busy = 'issuing' | 'checking' | 'unlinking';
type Flag = 'unknown' | 'unbound' | 'bound';
type Challenge = Readonly<{ code: string; expiresAt: number }>;

export interface BindingView {
  signedIn: boolean;
  status: Flag;
  busy: Busy | null;
  pending: Challenge | null;
  error: 'request_failed' | null;
}

type SessionRef = {
  current(): BaasSession | null;
  run<T>(expected: BaasSession, task: () => Promise<T>): Promise<T>;
};

/**
 * Transport still needs the verified production adapter. Never accept or
 * send account IDs, OpenIDs, stored grants, or a client-selected scope.
 */
export interface WeChatBindingApi {
  issue(): Promise<unknown>;  // {code,expiresAt} or null (already linked)
  status(): Promise<unknown>; // {bound:boolean}, from the authenticated account
  unlink(): Promise<unknown>; // {status:'unbound'}, after server-side revocation
}

const EMPTY: BindingView = {signedIn:false,status:'unknown',busy:null,pending:null,error:null};
const saneCode = /^[A-Za-z0-9_-]{22}$/;

function response(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid binding response');
  return value as Record<string, unknown>;
}

export function wechatBindingController(session: SessionRef, api: WeChatBindingApi, now = Date.now) {
  let owner: BaasSession | null = null;
  let revision = 0;
  let state: BindingView = EMPTY;

  function sync() {
    const current = session.current();
    if (owner !== current) {
      owner = current;
      revision++;
      state = {...EMPTY,signedIn:Boolean(current)};
    }
    if (state.pending && state.pending.expiresAt <= now()) state = {...state,pending:null};
    return current;
  }

  function snapshot(): BindingView { sync(); return {...state}; }

  function clear(): BindingView {
    // Use when the page is no longer visible or before an account transition.
    // In-flight callbacks must not bring a previously hidden code back.
    revision++;
    owner = session.current();
    state = {...EMPTY,signedIn:Boolean(owner)};
    return snapshot();
  }

  async function perform(kind: Busy, task: () => Promise<unknown>, apply: (result: unknown) => void): Promise<BindingView> {
    const expected = sync();
    if (!expected || state.busy) return snapshot();
    const started = revision;
    state = {...state,busy:kind,error:null,...(kind==='checking' ? {} : {pending:null})};
    try {
      const result = await session.run(expected, () => {
        if (sync() !== expected || started !== revision) throw Error('Binding view changed');
        return task();
      });
      if (sync() === expected && started === revision) apply(result);
    } catch {
      if (sync() === expected && started === revision) {
        // Request may have reached the server despite an acknowledgment failure;
        // never claim unlink succeeded. Refresh is required to resolve uncertainty.
        state = {...state,error:'request_failed',...(kind==='unlinking'?{status:'unknown' as const}:{})};
      }
    } finally {
      if (sync() === expected && started === revision) state = {...state,busy:null};
    }
    return started === revision && sync() === expected ? snapshot() : {...EMPTY};
  }

  return {
    snapshot,
    clear,
    issue() {
      return perform('issuing', () => api.issue(), raw => {
        if (raw === null) {state = {...state,status:'bound',pending:null}; return;}
        const value = response(raw);
        const {code,expiresAt} = value;
        const timestamp = now();
        if (typeof code !== 'string' || code.length !== 22 || !saneCode.test(code) || typeof expiresAt !== 'number' ||
            !Number.isSafeInteger(expiresAt) || expiresAt <= timestamp || expiresAt > timestamp + 10*60*1000) {
          throw Error('Invalid challenge');
        }
        state = {...state,status:'unbound',pending:Object.freeze({code,expiresAt})};
      });
    },
    refresh() {
      return perform('checking', () => api.status(), raw => {
        const {bound} = response(raw);
        if (typeof bound !== 'boolean') throw Error('Invalid binding status');
        state = {...state,status:bound?'bound':'unbound',pending:bound?null:state.pending};
      });
    },
    unlink() {
      return perform('unlinking', () => api.unlink(), raw => {
        if (response(raw).status !== 'unbound') throw Error('Revocation not confirmed');
        state = {...state,status:'unbound',pending:null};
      });
    },
  };
}
