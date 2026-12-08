const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { createInboxSync } = require('../../.ingest-dist/server/minapp-wechat-sync-entry.js');

test('only committed inbox rows are journaled for the account bound when the message was sent', async () => {
  const appId = 'fixture-official';
  const identityPepper = 'fixture-only-not-a-production-secret';
  const sender = 'fixture-sender';
  const time = 1700000010000;
  const journal = [];
  let durableRow;
  const binding = {
    account_id: 17,
    sender_key: createHmac('sha256', identityPepper)
      .update(JSON.stringify(['cornotes-wechat-binding-v1', appId, sender])).digest('hex'),
    binding_status: 'bound', verified_at: new Date(time - 5000).toISOString(),
    code_hash: 'a'.repeat(48), expires_at: 0, revision: 'b'.repeat(48),
    read_perm: [], write_perm: [],
  };
  class Query {
    filters = [];
    compare(field, operator, value) {
      assert.equal(operator, '=');
      this.filters.push([field, value]);
    }
  }
  class TableObject {
    constructor(name) { this.name = name; }
    async get(id) {
      assert.equal(this.name, 42);
      assert.equal(id, durableRow?.id);
      return { data: durableRow };
    }
    limit() { return this; }
    setQuery(query) { this.query = query; return this; }
    async find() {
      const rows = this.name === 'cornotes_wechat_bindings' ? [binding] : journal;
      return { data: { objects: rows.filter(row => this.query.filters.every(([k, v]) => row[k] === v)) } };
    }
    create() {
      assert.equal(this.name, 99);
      let fields;
      return {
        set(values) { fields = values; },
        async save() { journal.push(fields); },
      };
    }
  }
  const receive = createInboxSync({ appId, identityPepper, inboxTable: 42, journalTable: 99 }, { Query, TableObject }, () => time);
  function event(fields = {}) {
    durableRow = {
      id: 'fixture-row', message_key: 'fixture-key', msg_type: 'text',
      body: JSON.stringify({
        source: 'wechat_official_account', app_id: appId, MsgType: 'text', MsgId: '1234567890123456789',
        FromUserName: sender, Content: '生产验收样例', CreateTime: String(time / 1000), ...fields,
      }),
    };
    return { eventType: 'flex_schema', data: {
      subject: 'FlexSchema', event: 'on_create', schema_id: 42, after: { id: durableRow.id },
    } };
  }
  await assert.rejects(receive({ ...event(), eventType: 'sdk' }), /Untrusted/);
  await assert.rejects(receive({ ...event(), data: { ...event().data, schema_id: 43 } }), /Untrusted/);
  await assert.rejects(receive(event({ app_id: 'another-official' })), /Invalid/);
  assert.deepEqual(await receive(event({ CreateTime: String(time / 1000 - 20) })), { status: 'awaiting_binding_or_history_confirmation' });
  assert.deepEqual(await receive(event({ FromUserName: 'somebody-else' })), { status: 'awaiting_binding_or_history_confirmation' });
  assert.deepEqual(await receive(event({ Content: '绑定 fixture_code_123' })), { status: 'pending_or_unsupported' });
  assert.equal(journal.length, 0);
  assert.deepEqual(await receive(event()), { status: 'saved' });
  assert.deepEqual(await receive({eventType: 'flex_schema', data: {
    id: durableRow.id, body: 'forged text must not be used',
  }}), { status: 'duplicate' });
  assert.equal(journal.length, 1);
  assert.equal(journal[0].created_by, 17);
  assert.deepEqual(journal[0].read_perm, ['user:17']);
  assert.deepEqual(journal[0].write_perm, ['user:17']);
  assert.equal(JSON.parse(journal[0].body).source, 'official');
});
