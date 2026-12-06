#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "[1/4] Checking JS syntax..."
find src -name "*.js" -print0 | xargs -0 -n1 node --check

echo "[2/4] Checking dictionary schema..."
python3 tools/check_schema.py

echo "[3/4] Running contract and unit tests..."
npm run test:contracts
node --test tests/unit/example-selection.test.cjs tests/unit/tureng.test.cjs tests/unit/range-word.test.cjs

VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync('src/manifest.json','utf8')).version)")"
mkdir -p dist
OUT_ZIP="dist/trdicextension-${VERSION}.zip"
rm -f "$OUT_ZIP"

echo "[4/4] Packaging $OUT_ZIP..."
(
  cd src
  zip -r -q "../$OUT_ZIP" . \
    -x "*.DS_Store" "*__MACOSX*" "*/.*"
)

FILE_COUNT="$(unzip -l "$OUT_ZIP" | tail -n 1 | awk '{print $2}')"
SIZE_HUMAN="$(du -h "$OUT_ZIP" | awk '{print $1}')"
echo "Package ready: $OUT_ZIP ($SIZE_HUMAN, $FILE_COUNT files)"
