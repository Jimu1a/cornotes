const test = require('node:test');
const assert = require('node:assert/strict');
const { minappWechatImage, OfficialImageUnavailable } = require('../../.ingest-dist/server/minapp-wechat-image.js');

test('trusted WeChat image links are upgraded to HTTPS and fetched without authentication or redirects', async () => {
  const bytes = Buffer.from('ffd8ffe0123456', 'hex');
  const image = minappWechatImage({ async get(url, options) {
    assert.equal(url, 'https://mmbiz.qpic.cn/mmbiz_jpg/fixture/0');
    assert.equal(options.responseType, 'arraybuffer');
    assert.equal(options.maxRedirects, 0);
    assert.equal(options.maxContentLength, 6 * 1024 * 1024);
    assert.equal(options.headers.Authorization, undefined);
    return { status: 200, data: bytes };
  } });
  assert.deepEqual(await image('http://mmbiz.qpic.cn/mmbiz_jpg/fixture/0'), { bytes, mime: 'image/jpeg' });
});

test('invalid host, user credentials, empty or fake files and redirects are not accepted', async () => {
  const image = minappWechatImage({ async get() { assert.fail('an untrusted URL must not be fetched'); } });
  for (const url of ['https://mmbiz.qpic.cn.example.test/file', 'https://a@mmbiz.qpic.cn/file',
    'https://mmbiz.qpic.cn:8080/file', 'http://127.0.0.1/x', undefined]) {
    await assert.rejects(image(url), OfficialImageUnavailable);
  }
  const url = 'https://mmbiz.qpic.cn/file';
  const fake = minappWechatImage({ async get() { return { status: 200, data: Buffer.from('<html>') }; } });
  await assert.rejects(fake(url), OfficialImageUnavailable);
  const redirect = minappWechatImage({ async get() { throw { response: { status: 302 }, config: { url } }; } });
  await assert.rejects(redirect(url), OfficialImageUnavailable);
  const failed = minappWechatImage({ async get() { throw { code: 'ECONNABORTED', message: url, config: { url } }; } });
  await assert.rejects(failed(url), error => error.code === 'ETIMEDOUT' && !JSON.stringify(error).includes(url) && !error.message.includes(url));
});
