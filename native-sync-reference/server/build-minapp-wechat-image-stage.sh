#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm exec --yes --package=esbuild@0.25.12 -- esbuild server/minapp-wechat-image-stage.ts server/minapp-wechat-binding.ts --bundle --platform=node --target=node12 --format=cjs --outbase=. --outdir=.ingest-dist
node --test server/tests/minapp-wechat-image-stage.test.cjs
