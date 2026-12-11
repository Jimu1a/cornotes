import { mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const cloud=process.argv.includes('--baas-release-candidate');
const dir=join(root,cloud?'dist-baas-release':'dist-release');
const vendorPath='vendor/sdk-wechat.3.23.6.js';
if (cloud) {
 const archive=join(root,'sdk-wechat.3.23.6.zip');
 if(createHash('sha256').update(readFileSync(archive)).digest('hex')!=='b78b47bba1d39e12e700d3176e043433f1f37c524f322a24871d16bfb7da16c9')throw Error('知晓云 SDK 压缩包校验失败');
 const expected=Buffer.concat([Buffer.from('var window = {};\nvar regeneratorRuntime = require("./regenerator-runtime.js");\n'),execFileSync('unzip',['-p',archive,'sdk-wechat.3.23.6.js'])]);
 if(!readFileSync(join(dir,vendorPath)).equals(expected))throw Error('打包后的知晓云 SDK 与原版不符');
 const source=readFileSync(join(dir,'core/baas-config.js'),'utf8');
 const raw=source.match(/,config:(\{[^\r\n]+\})\}\);\s*$/)?.[1];
 const config=raw&&JSON.parse(raw);
 if(!config || config.environmentId!=='production' || config.syncCandidate!==true || config.authOnly!==false || config.verifySync!==false ||
    !/^[a-z0-9_-]{3,128}$/i.test(config.clientId||'') || !/^[a-z][a-z0-9_]{2,63}$/.test(config.officialBindingFunction||'') ||
    Object.keys(config).some(k=>!['clientId','environmentId','syncCandidate','authOnly','verifySync','officialBindingFunction','tableId','legacyTableId','officialMediaTableId'].includes(k))) {
   throw Error('发布候选中的知晓云配置无效或启用了诊断');
 }
 const ids=[config.tableId,config.legacyTableId,config.officialMediaTableId];
 if(ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==3)throw Error('同步、历史与附件须使用各自的生产表');
 const project=JSON.parse(readFileSync(join(dir,'project.config.json'),'utf8'));
 const original=JSON.parse(readFileSync(join(root,'project.config.json'),'utf8'));
 if(!/^wx[0-9a-f]{16}$/i.test(project.appid)||project.appid!==original.appid||project.miniprogramRoot!=='./'||project.setting?.urlCheck!==true) {
   throw Error('发布候选的原生项目或合法域名检查配置不符');
 }
}
const files=[];
function walk(folder){for(const e of readdirSync(folder,{withFileTypes:true})){const p=join(folder,e.name);if(e.isDirectory())walk(p);else if(e.isFile())files.push(p);else throw Error('发布候选不允许符号链接: '+relative(dir,p));}}
walk(dir);
const bannedPath=/(?:^|\/)(?:\.env(?:\.|$)|tests?|server|release-checks|node_modules|project\.private\.config\.json|\.git)(?:\/|$)|\.map$|\.sqlite(?:-wal|-shm)?$/i;
const secretPatterns=[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, /AKID[A-Za-z0-9]{24,}/, /(?:appsecret|secretkey|api[_-]?key|access[_-]?token)\s*["']?\s*[:=]\s*["'][A-Za-z0-9._/+\-=]{20,}["']/i];
for(const file of files){const name=relative(dir,file).split('\\').join('/');if(bannedPath.test(name))throw Error('发布包包含不允许文件 '+name);
 if(/\.(?:js|json|wxss|wxml|svg|txt)$/i.test(name)){const content=readFileSync(file,'utf8');if(secretPatterns.some(p=>p.test(content)))throw Error('疑似密钥，需人工检查 '+name);if(name.endsWith('.js')&&!(cloud&&name===vendorPath)&&/\bdebugger\s*;|\bconsole\.(?:log|debug)\s*\(/.test(content))throw Error('发现调试语句 '+name);}}
const seed=readFileSync(join(dir,'core/seed.js'),'utf8');
if(!seed.includes('notes:[]')||/想做一个更轻的记录工具|几个值得收藏的网站|窗边的光/.test(seed))throw Error('发布包含默认演示数据');
if(!readFileSync(join(dir,'core/runtime.js'),'utf8').includes('exports.releaseCandidate=true'))throw Error('发布模式开关未启用');
if(JSON.parse(readFileSync(join(dir,'app.json'),'utf8')).__usePrivacyCheck__!==true)throw Error('隐私检查未启用');
const cfg=JSON.parse(readFileSync(join(root,'project.config.json'),'utf8'));
const digest=createHash('sha256');for(const file of files.sort()){digest.update(relative(dir,file));digest.update('\0');digest.update(readFileSync(file));}
const bytes=files.reduce((s,f)=>s+statSync(f).size,0);
const common={files:files.length,bytes,sha256:digest.digest('hex'),builtAt:new Date().toISOString(),appIdConfigured:/^wx[0-9a-f]{16}$/i.test(cfg.appid||''),uploaded:false,submittedForReview:false,published:false};
const summary=cloud?{...common,compiledRoot:'dist-baas-release/',activeProjectRoot:'./',storageMode:'Zhixiaoyun production sync and private official-account attachments',localChecksPassed:true}
 :{...common,candidateVersion:'1.0.1-rc.2',visualBaseline:'V30.5.3 (parity verification in progress)',compiledRoot:'dist-release/',activeProjectRoot:cfg.miniprogramRoot,appIdOwnershipVerified:false,storageMode:'local notebook + CloudBase official-account text',productionEligible:false,blockedBy:['Zhixiaoyun test application and verified accounts not available','WeChat request domain, privacy and sensor behavior not verified on device']};
if(cloud)mkdirSync(join(root,'.ingest-dist'),{recursive:true});
writeFileSync(join(root,cloud?'.ingest-dist/baas-release-manifest.json':'release-manifest.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
