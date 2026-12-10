const test = require('node:test');
const assert = require('node:assert/strict');
const { wechatTemporaryMediaSource } = require('../../.ingest-dist/server/wechat-media.js');

const appId = 'wx' + 'a'.repeat(16);
const appSecret = 'b'.repeat(32);
const jpeg = Buffer.from('ffd8ffe0123456', 'hex');
const mp4 = Buffer.from('000000186674797069736f6d', 'hex');
const startToken = 'fixture-token-original';
const nextToken = 'fixture-token-renewed';
const tokenResponse = (token = startToken) => Response.json({ access_token: token, expires_in: 7200 });
const input = (kind = 'image', fields = {}) => ({
  account: appId, kind, mediaId: 'fixture-media', maxBytes: 1024, signal: new AbortController().signal, ...fields,
});

test('authorized media downloads use a cached stable credential and refresh once after expiry', async () => {
  let tokenRequests = 0;
  let mediaRequests = 0;
  const media = wechatTemporaryMediaSource({ appId, appSecret, fetch: async (url, init) => {
    assert.equal(url.origin, 'https://api.weixin.qq.com');
    assert.equal(init.redirect, 'manual');
    if (url.pathname === '/cgi-bin/stable_token') {
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(init.body), {
        grant_type: 'client_credential', appid: appId, secret: appSecret, force_refresh: false,
      });
      return tokenResponse(tokenRequests++ ? nextToken : startToken);
    }
    assert.equal(url.pathname, '/cgi-bin/media/get');
    assert.equal(url.searchParams.get('media_id'), 'fixture-media');
    assert.equal(url.searchParams.get('access_token'), mediaRequests < 2 ? startToken : nextToken);
    return mediaRequests++ === 1 ? Response.json({ errcode: 42001 }) :
      new Response(jpeg, { headers: { 'Content-Type': 'application/octet-stream' } });
  } });
  await assert.rejects(media.download(input('image', { account: 'different-account' })), /media_request_rejected/);
  assert.equal(tokenRequests, 0);
  assert.deepEqual(await media.download(input()), { bytes: jpeg, mime: 'image/jpeg' });
  assert.deepEqual(await media.download(input()), { bytes: jpeg, mime: 'image/jpeg' });
  assert.equal(tokenRequests, 2);
  assert.equal(mediaRequests, 3);
});

test('video offers only follow approved HTTPS hosts and never send the account credential on that request', async () => {
  let offer = 'https://mpvideo.qpic.cn/clip?signature=fixture';
  let secondaryRequests = 0;
  const media = wechatTemporaryMediaSource({ appId, appSecret, fetch: async (url, init) => {
    if (url.pathname === '/cgi-bin/stable_token') return tokenResponse();
    if (url.pathname === '/cgi-bin/media/get') return Response.json({ video_url: offer });
    secondaryRequests++;
    assert.equal(url.hostname, 'mpvideo.qpic.cn');
    assert.equal(init.body, undefined);
    assert.equal(init.headers, undefined);
    assert.equal(url.searchParams.has('access_token'), false);
    return new Response(mp4, { headers: { 'Content-Type': 'video/mp4' } });
  } });
  assert.deepEqual(await media.download(input('video')), { bytes: mp4, mime: 'video/mp4' });
  for (const bad of [
    'https://mpvideo.qpic.cn.example.org/clip', 'http://mpvideo.qpic.cn/clip',
    'https://mpvideo.qpic.cn/clip?Access_Token=fixture',
  ]) {
    offer = bad;
    await assert.rejects(media.download(input('video')), error => error.message === 'media_download_url_rejected' && error.terminal);
  }
  assert.equal(secondaryRequests, 1);
});

test('private media fails honestly on unsupported permissions, oversized replies and false content types', async () => {
  let response = () => Response.json({ errcode: 48001, errmsg: startToken });
  const media = wechatTemporaryMediaSource({ appId, appSecret, fetch: async url =>
    url.pathname === '/cgi-bin/stable_token' ? tokenResponse() : response(),
  });
  await assert.rejects(media.download(input()), error => error.message === 'media_api_permission_unavailable' && error.terminal);
  response = () => new Response(new Uint8Array(1025), { headers: { 'Content-Type': 'image/jpeg' } });
  await assert.rejects(media.download(input()), error => error.message === 'media_size_limit' && error.terminal);
  response = () => new Response(jpeg, { headers: { 'Content-Type': 'image/png' } });
  await assert.rejects(media.download(input()), error => error.message === 'media_format_rejected' && error.terminal);
});
