import { mkdirSync, openSync, closeSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { callbackServer } from './http';
import { SqliteRepository } from './sqlite';
import { worker } from './worker';
import type { CallbackConfig } from './wechat';
import { wechatTemporaryMediaSource } from './wechat-media';

// Local verification service. Upstream media is enabled only with the account's private credential.
const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw Error(`Missing server-only setting: ${name}`);
  return v;
};
const mode = process.env.CORNOTES_WECHAT_MODE || 'safe';
if (mode !== 'safe' && mode !== 'compat' && mode !== 'plain') throw Error('Invalid callback mode');
const config: CallbackConfig = {
  appId: required('CORNOTES_OA_APP_ID'), recipient: required('CORNOTES_OA_RECIPIENT'),
  token: required('CORNOTES_OA_TOKEN'), identityPepper: required('CORNOTES_IDENTITY_PEPPER'), mode,
  encodingAESKey: mode !== 'plain' ? required('CORNOTES_OA_AES_KEY') : undefined,
};
const port = Number(process.env.CORNOTES_INGEST_PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid local port');
process.umask(0o077);
const dbFile = resolve(process.env.CORNOTES_DB_FILE || '.ingest-data/cornotes.sqlite');
mkdirSync(dirname(dbFile), { recursive: true, mode: 0o700 });
try { closeSync(openSync(dbFile, 'ax', 0o600)); }
catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
if (process.platform !== 'win32' && (statSync(dbFile).mode & 0o077) !== 0) throw Error('Local database permissions must be private');
const repo = new SqliteRepository(dbFile, config.identityPepper);
const app = callbackServer(config, repo);
const appSecret = process.env.CORNOTES_OA_APP_SECRET;
const media = appSecret ? wechatTemporaryMediaSource({ appId: config.appId, appSecret }) : undefined;
const step = worker(repo, { media });
let timer: ReturnType<typeof setTimeout> | undefined, running = false, stopping = false;
async function pump() {
  if (stopping) return;
  running = true;
  let delay = 300;
  try { if (await step() !== 'idle') delay = 20; }
  catch { console.error('Worker could not process the local queue; will retry'); }
  finally {
    running = false;
    if (stopping) return;
    timer = setTimeout(pump, delay);
  }
}
app.listen(port, '127.0.0.1', () => { console.log(`Local webhook: http://127.0.0.1:${port}/wechat/official (not deployed)`); void pump(); });
function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  app.close(() => {
    const finish = () => { if (running) setTimeout(finish, 50); else repo.close(); };
    finish();
  });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
