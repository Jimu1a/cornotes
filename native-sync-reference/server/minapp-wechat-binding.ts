import { createHmac, randomBytes } from 'crypto';

export type Account = string;
export type Link = { account: Account; senderKey: string; createdAt: number; revision: string };
export type Challenge = { account: Account; tokenHash: string; expiresAt: number };

/**
 * One serializable transaction per scope. The implementation must provide
 * durable rollback on error, database uniqueness for both link lookups, and
 * the same commit for consuming a challenge and writing its link.
 *
 * Production must not substitute separate network requests for atomic().
 */
export interface BindingStore {
  atomic<T>(scope: string, operation: (tx: BindingTransaction) => Promise<T>): Promise<T>;
}
export interface BindingTransaction {
  challengeByHash(hash: string): Promise<Challenge | null>;
  replaceChallenge(challenge: Challenge): Promise<void>;
  removeChallenge(account: Account): Promise<void>;
  linkByAccount(account: Account): Promise<Link | null>;
  linkBySender(senderKey: string): Promise<Link | null>;
  insertLink(link: Link): Promise<void>;
  removeLink(account: Account): Promise<void>;
}

const TTL_MS = 5 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

function requireId(value: string) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 ||
      /[^A-Za-z0-9_-]/.test(value)) throw new Error('Invalid authenticated identity');
  return value;
}

/** Accept only an explicitly addressed binding message, not ordinary notes. */
export function parseBindCommand(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 64) return null;
  const match = /^绑定[ \t]+([A-Za-z0-9_-]{22})$/.exec(text);
  // JS '$' also accepts a final newline; command must consume all text.
  return match && match[0] === text ? match[1] : null;
}

function generatedToken(): string {
  return randomBytes(16).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Domain layer, not a public cloud endpoint. Callers must derive account
 * from the authenticated mini-program session and sender from the already
 * authenticated WeChat V2 event, never from client-provided IDs.
 */
export function wechatBinding(store: BindingStore, config: {
  scope: string; // server-owned environment / mini-program / official-account namespace
  secret: Buffer;
  now?: () => number;
}) {
  const scope = requireId(config.scope);
  if (!Buffer.isBuffer(config.secret) || config.secret.length < 32) throw new Error('Binding secret not configured');
  const secret = Buffer.from(config.secret);
  const digest = (kind: 'challenge' | 'sender', value: string) =>
    createHmac('sha256', secret).update(JSON.stringify([scope, kind, value])).digest('hex');
  const now = () => {
    const value = (config.now ?? Date.now)();
    if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(value + TTL_MS)) {
      throw new Error('Invalid binding clock');
    }
    return value;
  };

  return {
    /** Returns the code only to the authenticated mini-program account. */
    async issue(account: Account): Promise<{ code: string; expiresAt: number } | null> {
      requireId(account);
      return store.atomic(scope, async tx => {
        if (await tx.linkByAccount(account)) return null;
        const code = generatedToken();
        const expiresAt = now() + TTL_MS;
        await tx.replaceChallenge({ account, tokenHash: digest('challenge', code), expiresAt });
        return { code, expiresAt };
      });
    },
    /** No message history import and no identity details in the response. */
    async redeem(sender: string, command: unknown): Promise<'bound' | 'unavailable' | 'not_command'> {
      requireId(sender);
      const code = parseBindCommand(command);
      if (!code) return 'not_command';
      const tokenHash = digest('challenge', code), senderKey = digest('sender', sender);
      return store.atomic(scope, async tx => {
        const challenge = await tx.challengeByHash(tokenHash);
        if (!challenge) return 'unavailable';
        const timestamp = now();
        if (challenge.expiresAt <= timestamp) {
          await tx.removeChallenge(challenge.account);
          return 'unavailable';
        }
        if (await tx.linkByAccount(challenge.account) || await tx.linkBySender(senderKey)) return 'unavailable';
        await tx.insertLink({ account: challenge.account, senderKey, createdAt: timestamp, revision: randomBytes(16).toString('hex') });
        await tx.removeChallenge(challenge.account);
        return 'bound';
      });
    },
    /** Server-only: resolve the trusted sender in the caller's existing transaction. */
    linkInTransaction(sender: string, tx: BindingTransaction): Promise<Link | null> {
      return tx.linkBySender(digest('sender', requireId(sender)));
    },
    /** Unlinks only the authenticated account and invalidates outstanding codes. */
    async revoke(account: Account): Promise<void> {
      requireId(account);
      await store.atomic(scope, async tx => {
        await tx.removeChallenge(account);
        await tx.removeLink(account);
      });
    },
  };
}
