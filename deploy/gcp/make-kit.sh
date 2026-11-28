#!/bin/bash
# Makes the kit deploy-demo.sh uploads, from this checkout, into a folder (default ./kit):
#   halleydesk-app.tgz              the application without tests, documents and the voice pack
#   halleydesk-voice.tar.part-*     the recorded voice pack (web-src/voice), in pieces under 3.5 MB so each can be
#                                   uploaded through the Cloud Shell page; left out when there is no pack
#   deploy-demo.sh, vm-startup.sh
# Usage: bash deploy/gcp/make-kit.sh [out-dir]
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-$ROOT/kit}
rm -rf "$OUT"; mkdir -p "$OUT"
tar -czf "$OUT/halleydesk-app.tgz" -C "$ROOT" --exclude='./node_modules' --exclude='./test' --exclude='./dist' --exclude='./data' --exclude='./docs' \
  --exclude='./tools/ml' --exclude='./src/web/dist' --exclude='./web-src/voice' --exclude='./kit' --exclude='*.test.ts' --exclude='./BRIEF.md' --exclude='./PROGRAM.md' .
if [ -f "$ROOT/web-src/voice/index.json" ]; then
  tar -cf - -C "$ROOT/web-src" voice | split -b 3500k - "$OUT/halleydesk-voice.tar.part-"
fi
cp "$ROOT/deploy/gcp/deploy-demo.sh" "$ROOT/deploy/gcp/vm-startup.sh" "$OUT/"
ls -la "$OUT"
