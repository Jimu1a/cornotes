#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm exec --yes --package=esbuild@0.25.12 -- esbuild miniprogram/core/wechat-binding-controller.ts miniprogram/core/baas-session.ts --bundle --platform=node --target=node12 --format=cjs --outdir=.ingest-dist/miniprogram
node --test tests/wechat-binding-controller.test.cjs
