#!/bin/sh
set -eu
cd "$(dirname "$0")"
dist=../.ingest-dist/server
npm exec --yes --package=esbuild@0.25.12 -- esbuild minapp-wechat-event.ts minapp-wechat-inbox.ts minapp-wechat-runtime.ts --bundle --platform=node --target=node12 --format=cjs --outdir="$dist"
npm exec --yes --package=esbuild@0.25.12 -- esbuild minapp-wechat-runtime.ts --bundle --platform=node --target=node12 --format=iife --global-name=CornotesWechatReceiver --outfile="$dist/cornotes-wechat-cloud.js"
cat >> "$dist/cornotes-wechat-cloud.js" <<'JS'
exports.main = function cornotesWechatMessage(event, callback) {
  CornotesWechatReceiver.main(event, callback);
};
JS
node --check "$dist/cornotes-wechat-cloud.js"
node --test tests/minapp-wechat-event.test.cjs tests/minapp-wechat-runtime.test.cjs
