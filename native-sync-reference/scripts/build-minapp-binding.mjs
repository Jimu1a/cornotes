import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const sync = process.argv.includes('--inbox-sync');
const entry = sync ? 'minapp-wechat-sync-entry' : 'minapp-wechat-binding-entry';
const server = [entry, 'minapp-wechat-binding', 'minapp-wechat-binding-store', 'minapp-wechat-event'];
if (sync) server.push('minapp-wechat-note', 'minapp-wechat-journal', 'media-format', 'minapp-wechat-media-store', 'minapp-wechat-image');
const files = server.map(name => ['./' + name, '../server/' + name + '.ts']);
if (sync) files.push(['../miniprogram/core/model', '../miniprogram/core/model.ts']);
const modules = files.map(([name, path]) => {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
  }).outputText;
  return `${JSON.stringify(name)}: function (module, exports, require) {\n${compiled}\n}`;
});
const output = new URL('../.ingest-dist/minapp/' + (sync ? 'cornotes-wechat-sync.js' : 'cornotes-wechat-binding.js'), import.meta.url);
mkdirSync(new URL('.', output), { recursive: true });
writeFileSync(output, `'use strict';
const modules = {
${modules.join(',\n')}
};
const cache = Object.create(null);
function load(id) {
  if (id === 'node:crypto') return require('crypto');
  if (!Object.prototype.hasOwnProperty.call(modules, id)) throw new Error('Unexpected dependency');
  if (!cache[id]) {
    const module = { exports: {} };
    cache[id] = module;
    modules[id](module, module.exports, load);
  }
  return cache[id].exports;
}
module.exports = load(${JSON.stringify('./' + entry)});
`);
console.log(fileURLToPath(output));
