#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm exec --yes --package=esbuild@0.25.12 -- esbuild minapp-wechat-binding.ts --bundle --platform=node --target=node12 --format=cjs --outdir=../.ingest-dist/server
node --test tests/minapp-wechat-binding.test.cjs
