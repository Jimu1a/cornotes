const test = require('node:test');
const assert = require('node:assert/strict');
const { minappWechatBinding } = require('../../.ingest-dist/server/minapp-wechat-binding.js');

function fixture() {
  let time = 1700000000000;
  const rows = new Map();
  const by = (key, value) => [...rows.values()].find(row => row[key] === value) ?? null;
  const conflicts = row => ['sender_key', 'code_hash'].some(key => {
    const peer = by(key, row[key]);
    return peer && peer.account_id !== row.account_id;
  });
  const appId = 'fixture-official';
  const triggerEventType = 'wechat_message';
  const service = minappWechatBinding({
    appId, triggerEventType, identityPepper: 'fixture-only-identity-pepper-32-chars',
    now: () => time,
    store: {
      async byAccount(id) { return rows.get(id) ?? null; },
      async bySenderKey(key) { return by('sender_key', key); },
      async byCodeHash(code) { return by('code_hash', code); },
      async insert(row) {
        if (rows.has(row.account_id) || conflicts(row)) return false;
        rows.set(row.account_id, row);
        return true;
      },
      async replace(previous, row) {
        if (rows.get(previous.account_id)?.revision !== previous.revision ||
            previous.account_id !== row.account_id || conflicts(row)) return false;
        rows.set(row.account_id, row);
        return true;
      },
    },
  });
  return {
    service, rows, advance: ms => { time += ms; },
    sdk: (id, action, code) => service.handleSdk({
      eventType: 'sdk', request: { user: { id } }, data: { action, code, account_id: 999 },
    }),
    wx: (content, sender = 'fixture-sender') => ({
      eventType: triggerEventType, request: {}, data: { subject: 'WeChatMessage', payload: {
        _AppId: appId, MsgType: 'text', Content: content, FromUserName: sender, CreateTime: String(time / 1000),
      } },
    }),
  };
}

test('wechat claim needs owner confirmation and unbind blocks further routing', async () => {
  const { service, sdk, wx, rows, advance } = fixture();
  const { code } = await sdk(11, 'start');
  assert.match(code, /^[A-Za-z0-9_-]{16}$/);
  assert.ok(!JSON.stringify(rows.get(11)).includes(code));
  const command = wx('绑定 ' + code);
  const oldMessage = wx('before confirmation');
  assert.equal(await service.claimFromWechat(command), 'claimed');
  assert.equal(await service.resolveOwner(oldMessage), null);
  assert.deepEqual(await sdk(12, 'confirm', code), { state: 'unbound' });
  assert.deepEqual(await sdk(11, 'confirm', code), { state: 'bound' });
  advance(1000);
  assert.equal(await service.resolveOwner(oldMessage), null);
  const next = wx('after confirmation');
  assert.equal(await service.resolveOwner(next), 11);
  assert.deepEqual(await sdk(12, 'unbind'), { state: 'unbound' });
  assert.equal(await service.resolveOwner(next), 11);
  assert.deepEqual(await sdk(11, 'unbind'), { state: 'unbound' });
  assert.equal(await service.resolveOwner(next), null);
  assert.equal(await service.claimFromWechat(command), 'rejected');
  assert.ok(!JSON.stringify(rows.get(11)).includes('fixture-sender'));
});

test('expired, forged and concurrent claims cannot create a second binding', async () => {
  const { service, sdk, wx, advance } = fixture();
  const expired = await sdk(21, 'start');
  advance(600_000);
  assert.equal((await sdk(21, 'status')).state, 'expired');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + expired.code)), 'rejected');
  const first = await sdk(21, 'start');
  const second = await sdk(22, 'start');
  await assert.rejects(service.claimFromWechat({ ...wx('绑定 ' + first.code), eventType: 'sdk' }), /Untrusted/);
  const results = await Promise.all([
    service.claimFromWechat(wx('绑定 ' + first.code)),
    service.claimFromWechat(wx('绑定 ' + second.code)),
  ]);
  assert.deepEqual(results.sort(), ['claimed', 'rejected']);
  await assert.rejects(service.handleSdk({ eventType: 'sdk', data: { action: 'start', account_id: 21 } }), /Authenticated/);
});

test('an expired pending claim releases the sender while a confirmed binding retains it', async () => {
  const { service, sdk, wx, advance } = fixture();
  const abandoned = await sdk(31, 'start');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + abandoned.code)), 'claimed');
  const blocked = await sdk(32, 'start');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + blocked.code)), 'rejected');

  advance(300_000);
  assert.deepEqual(await sdk(31, 'status'), { state: 'expired' });
  const replacement = await sdk(32, 'start');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + replacement.code)), 'claimed');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + abandoned.code)), 'rejected');
  assert.deepEqual(await sdk(31, 'confirm', abandoned.code), { state: 'unbound' });
  assert.deepEqual(await sdk(32, 'confirm', replacement.code), { state: 'bound' });

  advance(300_000);
  const competing = await sdk(33, 'start');
  assert.equal(await service.claimFromWechat(wx('绑定 ' + competing.code)), 'rejected');
  assert.equal(await service.resolveOwner(wx('account still bound')), 32);
});

test('binding storage uses a revision-qualified update and clears confirmation on unlink', async () => {
  const { minappBindingStore } = require('../../.ingest-dist/server/minapp-wechat-binding-store.js');
  const row = {
    account_id: 17, sender_key: 'a'.repeat(64), binding_status: 'bound',
    verified_at: '2026-12-07T00:00:00.000Z',
    code_hash: 'b'.repeat(48), expires_at: 0, revision: 'c'.repeat(48),
  };
  let saved = { ...row, read_perm: [], write_perm: [] };
  let submittedFilter;
  class Query {
    filters = {};
    compare(key, op, value) { assert.equal(op, '='); this.filters[key] = value; }
  }
  class TableObject {
    setQuery(query) { this.query = query; return this; }
    limit() { return this; }
    async find() {
      const match = Object.entries(this.query.filters).every(([key, value]) => saved[key] === value);
      return { data: { objects: match ? [{ ...saved }] : [] } };
    }
    getWithoutData(query) {
      let fields, unset;
      return {
        set(values) { fields = values; },
        unset(key) { unset = key; },
        async update(options) {
          assert.deepEqual(options, { enableTrigger: false });
          submittedFilter = query.filters;
          if (!Object.entries(query.filters).every(([key, value]) => saved[key] === value)) {
            return { data: { succeed: 0 } };
          }
          assert.ok(!Object.hasOwn(fields, 'account_id'));
          saved = { ...saved, ...fields };
          if (unset) delete saved[unset];
          return { data: { succeed: 1 } };
        },
      };
    }
  }
  const store = minappBindingStore({ Query, TableObject }, 'fixture-bindings');
  const unlink = { ...row, sender_key: 'released-' + 'e'.repeat(48), binding_status: 'unbound', verified_at: null, revision: 'd'.repeat(48) };
  assert.equal(await store.replace(row, unlink), true);
  assert.deepEqual(submittedFilter, { account_id: row.account_id, revision: row.revision });
  assert.deepEqual(await store.byAccount(17), unlink);
  assert.equal(await store.replace(row, { ...row, revision: 'f'.repeat(48) }), false);
  assert.deepEqual(await store.byAccount(17), unlink);
  saved.read_perm = ['user:*'];
  await assert.rejects(store.byAccount(17), /no client read or write permission/);
});
