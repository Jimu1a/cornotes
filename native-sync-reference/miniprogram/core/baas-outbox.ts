import { clone } from './model';
import type { KeyValue } from './local';
import type { BaasSession, BaasSessionManager } from './baas-session';

export type BaasChange = { operationId: string; entityId: string; kind: 'note' | 'group' | 'membership' | 'profile' | 'preference'; action: 'put' | 'delete'; body?: unknown };
export type BaasAck = { operationId: string; createdBy: number };
export type BaasChangeTransport = {
  // Requires the test table to enforce row ownership server-side. The SDK token,
  // not a client-supplied user ID or a filter, determines the recorded owner.
  append(change: BaasChange, accountId: number): Promise<BaasAck>;
};
type Replica<T> = { version: 1; value: T; pending: BaasChange[] };

export function baasOutbox<T>(storage: KeyValue, sessions: BaasSessionManager, seed: () => T) {
  const key = (s: BaasSession) => s.scope + ':replica';
  function requireOwner(s: BaasSession) {
    if (sessions.current() !== s) throw Error('当前账号无权访问此工作区');
  }
  function open(s: BaasSession): Replica<T> {
    requireOwner(s);
    const stored = storage.read(key(s)) as Replica<T> | undefined;
    if (stored == null || (stored as unknown) === '') return { version: 1, value: clone(seed()), pending: [] };
    if (stored.version !== 1 || !Array.isArray(stored.pending) || !('value' in stored)) throw Error('工作区缓存无法读取，未覆盖已有内容');
    return clone(stored);
  }
  return {
    load(s: BaasSession) { return open(s).value; },
    merge(s:BaasSession, merge:(value:T,pending:BaasChange[])=>T) {
      const latest=open(s);
      const value=merge(latest.value,latest.pending);
      storage.write(key(s),{...latest,value});
      return value;
    },
    pendingCount(s: BaasSession) { return open(s).pending.length; },
    commit(s: BaasSession, value: T, changes: BaasChange[]) {
      const before = open(s);
      const ids = new Set(before.pending.map(op => op.operationId));
      const pending = before.pending.slice();
      for (const op of changes) {
        if (!/^[a-z0-9_-]{8,128}$/i.test(op.operationId) || !op.entityId) throw Error('无效的同步操作');
        if (ids.has(op.operationId)) throw Error('重复的同步操作编号');
        ids.add(op.operationId);
        pending.push(clone(op));
      }
      storage.write(key(s), { version: 1, value: clone(value), pending });
    },
    async flush(s: BaasSession, transport: BaasChangeTransport) {
      // A network retry re-uses the same server operation ID. A missing or
      // mismatched acknowledgement is never treated as success.
      for (const op of open(s).pending.slice(0, 40)) {
        const ack = await sessions.run(s, () => transport.append(op, s.accountId));
        if (ack?.operationId !== op.operationId || ack.createdBy !== s.accountId) throw Error('无法确认同步操作归属');
        const latest = open(s);
        latest.pending = latest.pending.filter(change => change.operationId !== op.operationId);
        storage.write(key(s), latest);
      }
    },
  };
}
