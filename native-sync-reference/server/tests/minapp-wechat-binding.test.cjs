const test = require('node:test');
const assert = require('node:assert/strict');
const { wechatBinding, parseBindCommand } = require('../../.ingest-dist/server/minapp-wechat-binding.js');

function fixture() {
  const namespaces = new Map();
  let queue = Promise.resolve(), timestamp = 100000;
  const faults = { consume: false };
  const blank = () => ({ challenges: new Map(), links: new Map() });
  // This is a rollback-capable, synchronous-memory test model, NOT a DB adapter.
  const store = {
    atomic(scope, op) {
      const current = queue.then(async () => {
        const original = namespaces.get(scope) ?? blank();
        const challenges = new Map(original.challenges), links = new Map(original.links);
        const tx = {
          async challengeByHash(hash) { return [...challenges.values()].find(c => c.tokenHash === hash) ?? null; },
          async replaceChallenge(challenge) { challenges.set(challenge.account, challenge); },
          async removeChallenge(account) {
            if (faults.consume) throw Error('fixture write failed');
            challenges.delete(account);
          },
          async linkByAccount(account) { return links.get(account) ?? null; },
          async linkBySender(sender) { return [...links.values()].find(link => link.senderKey === sender) ?? null; },
          async insertLink(link) {
            assert.equal(links.has(link.account), false);
            assert.equal([...links.values()].some(l => l.senderKey === link.senderKey), false);
            links.set(link.account, link);
          },
          async removeLink(account) { links.delete(account); },
        };
        const value = await op(tx);
        namespaces.set(scope, {challenges, links});
        return value;
      });
      queue = current.catch(() => {});
      return current;
    },
  };
  return {
    service(scope = 'fixture') { return wechatBinding(store,{scope,secret:Buffer.alloc(32,7),now:()=>timestamp}); },
    state(scope = 'fixture') { return namespaces.get(scope) ?? blank(); },
    clock(t) { timestamp = t; },
    faults,
  };
}
const cmd = code => '绑定 '+code;

test('only an exact command is recognized, never a normal note containing the phrase', () => {
  const code = 'a'.repeat(22);
  assert.equal(parseBindCommand(cmd(code)), code);
  for (const text of ['hello '+cmd(code),cmd(code)+'\n',cmd(code)+' some note','绑定'+code,cmd(code.slice(1)),null]) {
    assert.equal(parseBindCommand(text), null);
  }
});

test('one-use challenge stores only its 256-bit digest and expires at the boundary', async () => {
  const f = fixture(), service = f.service();
  const issued = await service.issue('accountA');
  assert.match(issued.code,/^[A-Za-z0-9_-]{22}$/);
  assert.equal(issued.expiresAt,400000);
  const challenge = f.state().challenges.get('accountA');
  assert.match(challenge.tokenHash,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(challenge).includes(issued.code),false);
  f.clock(issued.expiresAt);
  assert.equal(await service.redeem('senderA',cmd(issued.code)),'unavailable');
  assert.equal(f.state().links.size,0);
  assert.equal(f.state().challenges.size,0);
});

test('rotating a challenge invalidates the first, and competing redemptions have one winner', async () => {
  const f = fixture(), service = f.service();
  const old = await service.issue('accountA');
  const current = await service.issue('accountA');
  assert.equal(await service.redeem('senderA',cmd(old.code)),'unavailable');
  const outcomes = await Promise.all(['senderA','senderB'].map(sender => service.redeem(sender,cmd(current.code))));
  assert.deepEqual(outcomes.sort(),['bound','unavailable']);
  assert.equal(f.state().links.size,1);
  assert.equal(f.state().challenges.size,0);
  const link = f.state().links.get('accountA');
  assert.match(link.senderKey,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(link),/"sender[AB]"/);
  assert.equal(await service.issue('accountA'), null);
});

test('one official-account user cannot be claimed by two accounts concurrently', async () => {
  const f = fixture(), service = f.service();
  const issued = await Promise.all(['accountA','accountB'].map(a=>service.issue(a)));
  const outcomes = await Promise.all(issued.map(i=>service.redeem('senderA',cmd(i.code))));
  assert.deepEqual(outcomes.sort(),['bound','unavailable']);
  assert.equal(f.state().links.size,1);
});

test('failed challenge consumption rolls back the inserted link, so retry can succeed', async () => {
  const f = fixture(), service = f.service(), issued = await service.issue('accountA');
  f.faults.consume = true;
  await assert.rejects(service.redeem('senderA',cmd(issued.code)),/fixture write failed/);
  assert.equal(f.state().links.size,0);
  assert.equal(f.state().challenges.size,1);
  f.faults.consume = false;
  assert.equal(await service.redeem('senderA',cmd(issued.code)),'bound');
});

test('revoke is scoped and checks the account; a revoked or other-scope code cannot be redeemed', async () => {
  const f = fixture(), service = f.service(), other = f.service('other');
  const issued = await service.issue('accountA');
  assert.equal(await other.redeem('senderA',cmd(issued.code)),'unavailable');
  assert.equal(await service.redeem('senderA',cmd(issued.code)),'bound');
  await other.revoke('accountA');
  await service.revoke('accountB');
  assert.equal(f.state().links.size,1);
  await service.revoke('accountA');
  assert.equal(f.state().links.size,0);
  const fresh = await service.issue('accountA');
  await service.revoke('accountA');
  assert.equal(await service.redeem('senderA',cmd(fresh.code)),'unavailable');
});
