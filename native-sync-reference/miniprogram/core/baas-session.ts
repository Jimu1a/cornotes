// Built against the supplied Zhixiaoyun WeChat SDK 3.23.6 interface.
// This module never initializes the SDK on its own or replaces the CloudBase service.
type Credentials = { username: string; password: string } | { email: string; password: string };
export interface BaasSdk {
  init(clientId: string, options: { env?: string; autoLogin: false; logLevel: 'error' }): void;
  invoke?(name: string, data: Record<string, string>, sync: true): Promise<unknown>;
  auth: {
    loginWithWechat(data: null, options: { createUser: boolean }): Promise<unknown>;
    login(fields: Credentials): Promise<unknown>;
    register(fields: Credentials): Promise<unknown>;
    getCurrentUser(): Promise<unknown>;
    logout(): Promise<unknown>;
  };
}
export type BaasTestConfig = { clientId: string; environmentId: string; authOnly?: boolean; verifySync?: boolean; tableId?: number; syncCandidate?: boolean; officialBindingFunction?: string; legacyTableId?: number; officialMediaTableId?: number };
export type BaasSession = Readonly<{ accountId: number; scope: string }>;
type Key = { read(key: string): unknown; write(key: string, value: unknown): void };

export function baasSession(sdk: BaasSdk, config: BaasTestConfig, storage: Key) {
  const { clientId, environmentId } = config;
  const safe = (s: string) => /^[a-z0-9_-]{3,128}$/i.test(s);
  const production = environmentId === 'production' &&
    (config.authOnly===true || (config.syncCandidate===true&&Number.isSafeInteger(config.tableId)&&(config.tableId??0)>0));
  if (!safe(clientId) || !safe(environmentId) || (!production && /^(prod(uction)?|default|live)$/i.test(environmentId))) {
    throw Error('必须指定知晓云测试 Client ID 和独立测试环境');
  }
  sdk.init(clientId, { ...(production ? {} : {env:environmentId}), autoLogin: false, logLevel: 'error' });
  const namespace = 'cornotes:baas:v1:' + clientId + ':' + environmentId;
  const restoreKey = namespace + ':restore';
  let active: BaasSession | null = null;
  let switching = false;
  let inFlight: Promise<unknown> = Promise.resolve();

  function verify(user: unknown): BaasSession {
    const candidate = user as { id?: unknown; is_anonymous?: boolean; _anonymous?: boolean };
    const id = typeof candidate?.id === 'string' && /^[0-9]+$/.test(candidate.id) ? Number(candidate.id) : candidate?.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || candidate.is_anonymous || candidate._anonymous) {
      throw Error('未获得有效的知晓云账号');
    }
    return Object.freeze({ accountId: id, scope: namespace + ':' + id });
  }

  async function transition(getUser: () => Promise<unknown>, restoringId?: number): Promise<BaasSession> {
    if (switching) throw Error('账号正在切换');
    switching = true;
    const previous = active;
    active = null;
    try {
      await inFlight;
      if (restoringId === undefined) {
        storage.write(restoreKey, false);
        if (previous) await sdk.auth.logout();
      }
      const next = verify(await getUser());
      if (restoringId !== undefined && next.accountId !== restoringId) throw Error('知晓云登录账号与本机记录不一致');
      storage.write(restoreKey, next.accountId);
      active = next;
      return next;
    } catch (e) {
      try { storage.write(restoreKey, false); } catch { /* do not activate */ }
      // A rejected or invalid transition may have changed the SDK's own token.
      try { await sdk.auth.logout(); } catch { /* no local session is exposed */ }
      throw e;
    } finally { switching = false; }
  }

  const credentials = (name: string, password: string): Credentials => {
    const account=name.trim();
    if(!account || !password) throw Error('请输入账号和密码');
    return account.includes('@') ? {email:account,password} : {username:account,password};
  };
  return {
    current: () => active,
    async restore(): Promise<BaasSession | null> {
      const owner=storage.read(restoreKey);
      if(typeof owner!=='number'||!Number.isSafeInteger(owner)||owner<1)return null;
      return transition(() => sdk.auth.getCurrentUser(), owner);
    },
    // Creating a new WeChat account is explicit; do not silently split a password account.
    wechat: (createUser = false) => transition(() => sdk.auth.loginWithWechat(null, { createUser })),
    password(name: string, password: string) {
      const fields = credentials(name,password);
      return transition(() => sdk.auth.login(fields));
    },
    register(name: string, password: string) {
      const fields=credentials(name,password);
      return transition(() => sdk.auth.register(fields));
    },
    async logout() {
      if (switching) throw Error('账号正在切换');
      switching = true;
      active = null;
      try {
        let markerError:unknown;
        try {storage.write(restoreKey, false);} catch(e){markerError=e;}
        await inFlight;
        await sdk.auth.logout();
        if(markerError)throw markerError;
      } finally { switching = false; }
    },
    run<T>(expected: BaasSession, task: () => Promise<T>): Promise<T> {
      const assertCurrent = () => {
        if (switching || active !== expected) throw Error('知晓云登录状态已变化');
      };
      const result = inFlight.then(async () => { assertCurrent(); const value = await task(); assertCurrent(); return value; });
      inFlight = result.catch(() => {});
      return result;
    },
  };
}
export type BaasSessionManager = ReturnType<typeof baasSession>;
