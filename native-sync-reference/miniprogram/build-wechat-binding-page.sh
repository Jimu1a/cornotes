#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm exec --yes --package=esbuild@0.25.12 -- esbuild miniprogram/core/wechat-binding-controller.ts miniprogram/pages/wechat-binding/page.ts --bundle --platform=node --target=node12 --format=cjs --outbase=miniprogram --outdir=.ingest-dist/binding-page
node --test tests/wechat-binding-page.test.cjs
