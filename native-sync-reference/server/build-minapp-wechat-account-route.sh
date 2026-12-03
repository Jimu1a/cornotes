#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm exec --yes --package=esbuild@0.25.12 -- esbuild server/minapp-wechat-account-route.ts miniprogram/core/wechat-binding-controller.ts --bundle --platform=node --target=node12 --format=cjs --outbase=. --outdir=.ingest-dist
node --test server/tests/minapp-wechat-account-route.test.cjs
