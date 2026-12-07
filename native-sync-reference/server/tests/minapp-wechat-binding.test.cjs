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
