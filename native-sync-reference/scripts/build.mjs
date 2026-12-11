import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const isRelease = process.argv.includes('--release');
const isCloudRelease = process.argv.includes('--baas-release-candidate');
const verifySync = process.argv.includes('--baas-verify-sync');
const previewSync = process.argv.includes('--baas-sync-candidate');
const syncCandidate = previewSync || isCloudRelease;
const authOnly = verifySync || process.argv.includes('--baas-initialize');
if(syncCandidate&&authOnly)throw Error('同步候选与初始化构建不能混用');
const isBaasTest = authOnly || syncCandidate || process.argv.includes('--baas-test');
if (isRelease && isBaasTest || isCloudRelease && (previewSync || process.argv.includes('--baas-test'))) {
  throw Error('请独立指定本地发布、知晓云联调或知晓云发布候选');
}
const destination = isCloudRelease ? 'dist-baas-release' : isRelease ? 'dist-release' : previewSync ? 'dist-baas-sync' : isBaasTest ? 'dist-baas-test' : 'dist';
function copyStatic(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const a = join(src, entry.name), b = join(dest, entry.name);
    if (entry.isDirectory()) copyStatic(a, b);
    else if (!entry.name.endsWith('.ts')) cpSync(a, b);
  }
}
const staging = mkdtempSync('.staring-build-');
try {
  const result = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--outDir', staging], { stdio: 'inherit' });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else {
    copyStatic('miniprogram', staging);
    if (isBaasTest) {
      const production=authOnly||syncCandidate;
      const clientId=(production ? process.env.CORNOTES_BAAS_INIT_CLIENT_ID : process.env.CORNOTES_BAAS_TEST_CLIENT_ID) || '';
      const environmentId=production?'production':process.env.CORNOTES_BAAS_TEST_ENV_ID || '';
      const rawTableId=process.env.CORNOTES_BAAS_SYNC_TABLE_ID;
      const tableId=rawTableId?Number(rawTableId):undefined;
      if(tableId!==undefined&&(!/^\d+$/.test(rawTableId)||!Number.isSafeInteger(tableId)||tableId<1))throw Error('知晓云表 ID 必须为正整数');
      if(syncCandidate&&tableId===undefined)throw Error('同步候选需要明确的知晓云表 ID');
      const rawLegacyTableId=process.env.CORNOTES_BAAS_LEGACY_SYNC_TABLE_ID;
      const legacyTableId=rawLegacyTableId?Number(rawLegacyTableId):undefined;
      if(legacyTableId!==undefined&&(!syncCandidate||!/^\d+$/.test(rawLegacyTableId)||
         !Number.isSafeInteger(legacyTableId)||legacyTableId<1||legacyTableId===tableId)) {
        throw Error('旧同步表必须为不同的正整数表 ID，并且只能用于同步候选包');
      }
      if(!/^[a-z0-9_-]{3,128}$/i.test(clientId)||!/^[a-z0-9_-]{3,128}$/i.test(environmentId)||(!production&&/^(prod(uction)?|default|live)$/i.test(environmentId))) throw Error('请提供知晓云应用配置');
      const officialBindingFunction=process.env.CORNOTES_BAAS_BINDING_FUNCTION || undefined;
      if(officialBindingFunction&&(!syncCandidate||!/^[a-z][a-z0-9_]{2,63}$/.test(officialBindingFunction))) {
        throw Error('公众号绑定只允许在知晓云同步候选包中启用');
      }
      const rawMediaTableId = process.env.CORNOTES_BAAS_OFFICIAL_MEDIA_TABLE_ID;
      const officialMediaTableId = rawMediaTableId ? Number(rawMediaTableId) : undefined;
      if (officialMediaTableId !== undefined && (!syncCandidate || !/^\d+$/.test(rawMediaTableId) ||
          !Number.isSafeInteger(officialMediaTableId) || officialMediaTableId < 1 ||
          [tableId, legacyTableId].includes(officialMediaTableId))) throw Error('公众号附件需要独立的知晓云表 ID');
      if (isCloudRelease && (legacyTableId === undefined || !officialBindingFunction || officialMediaTableId === undefined)) {
        throw Error('请提供现有同步表、历史表、绑定函数和私有附件表的生产配置');
      }
      const archive='sdk-wechat.3.23.6.zip';
      if(createHash('sha256').update(readFileSync(archive)).digest('hex')!=='b78b47bba1d39e12e700d3176e043433f1f37c524f322a24871d16bfb7da16c9') throw Error('SDK 压缩包与用户提供的版本不一致');
      const member=spawnSync('unzip',['-p',archive,'sdk-wechat.3.23.6.js']);
      if(member.status!==0||member.stdout?.length!==181194)throw Error('无法读取原版知晓云 SDK');
      mkdirSync(join(staging,'vendor'));
      const resolve=createRequire(import.meta.url).resolve;
      cpSync(resolve('regenerator-runtime/runtime.js'),join(staging,'vendor/regenerator-runtime.js'));
      // The official UMD distribution assumes window and regeneratorRuntime.
      // Supply those in this module only and leave the original ZIP intact.
      writeFileSync(join(staging,'vendor/sdk-wechat.3.23.6.js'),Buffer.concat([
        Buffer.from('var window = {};\nvar regeneratorRuntime = require("./regenerator-runtime.js");\n'),
        member.stdout,
      ]));
      writeFileSync(join(staging,'core/baas-config.js'),`"use strict";
exports.testBaasBinding=()=>({sdk:require("../vendor/sdk-wechat.3.23.6.js"),config:${JSON.stringify({clientId,environmentId,authOnly,verifySync,tableId,syncCandidate,officialBindingFunction,legacyTableId,officialMediaTableId})}});
`);
      if(production){
        const cfg=JSON.parse(readFileSync('project.config.json','utf8'));
        const localConfig={appid:cfg.appid,projectname:isCloudRelease?'Cornotes':syncCandidate?'Cornotes-SDK-Sync':'Cornotes-SDK-Initialize',compileType:'miniprogram',miniprogramRoot:'./',setting:{urlCheck:true,es6:true}};
        writeFileSync(join(staging,'project.config.json'),JSON.stringify(localConfig));
      }
    }
    if (isRelease || isBaasTest) {
      // Build-only generated modules; keep the source and developer sample
      // notebook unchanged. The published artifact contains no sample records.
      writeFileSync(join(staging,'core/runtime.js'), '"use strict"; Object.defineProperty(exports,"__esModule",{value:true}); exports.releaseCandidate=true; exports.isPublicBuild=()=>true;\n');
      writeFileSync(join(staging,'core/seed.js'), '"use strict"; const empty=()=>({version:1,notes:[],groups:[],memberships:[]}); exports.seed=empty; exports.seedV8=empty;\n');
    }
    const { pages } = JSON.parse(readFileSync(join(staging, 'app.json'), 'utf8'));
    for (const page of pages) for (const ext of ['js', 'json', 'wxml', 'wxss']) readFileSync(join(staging, `${page}.${ext}`));
    cpSync(staging, destination, { recursive: true });
    console.log(isCloudRelease ? '知晓云发布候选：dist-baas-release/（未上传）' : isRelease ? '发布候选构建：dist-release/（未上传）' : previewSync ? '知晓云同步候选：dist-baas-sync/（未上传）' : isBaasTest ? '知晓云联调构建：dist-baas-test/（未上传）' : '开发构建：dist/');
  }
} finally { rmSync(staging, { recursive: true, force: true }); }
