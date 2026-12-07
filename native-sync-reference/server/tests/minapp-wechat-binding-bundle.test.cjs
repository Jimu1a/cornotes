const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');

test('packaged binding function runs status but blocks writes by default', () => {
  const root = resolve(__dirname, '../..');
  execFileSync(process.execPath, ['scripts/build-minapp-binding.mjs'], { cwd: root });
  const result = execFileSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    global.BaaS = {
      Query: class { compare(field, operator, value) { assert.deepEqual([field, operator, value], ['account_id', '=', 17]); } },
      TableObject: class {
        constructor(name) { assert.equal(name, 'cornotes_wechat_bindings'); }
        setQuery() { return this; } limit() { return this; }
        async find() { return { data: { objects: [] } }; }
        create() { assert.fail('writes must be disabled'); }
      },
    };
    const handler = require('./.ingest-dist/minapp/cornotes-wechat-binding.js').main;
    const event = { eventType: 'sdk', request: { user: { id: 17 } }, data: { action: 'status' } };
    (async () => {
      assert.deepEqual(await handler(event), { state: 'unbound' });
      await assert.rejects(handler({ ...event, data: { action: 'start' } }), /writes are disabled/);
      await assert.rejects(handler({ ...event, eventType: 'api_gateway' }), /Unsupported/);
      console.log('verified');
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      CORNOTES_OFFICIAL_APP_ID: 'fixture-only',
      CORNOTES_BINDING_IDENTITY_PEPPER: 'fixture-only-secret-not-for-production',
      CORNOTES_BINDINGS_WRITE_ENABLED: '',
    },
  });
  assert.equal(result.trim(), 'verified');
});
