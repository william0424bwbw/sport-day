#!/usr/bin/env bash
# 用寫入時的規則（src/shared/schema.ts 等）檢查備份資料，確認收緊規則不會擋到現有資料。
#   bash scripts/check-schema.sh                 # 檢查最近一次備份（backups/latest）
#   bash scripts/check-schema.sh <JSON 檔>...    # 檢查指定的檔案
# deploy.sh 在部署前用剛才的備份跑一次；不合就停止部署。
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$#" -eq 0 ]; then
  if [ ! -f backups/latest ]; then
    echo "找不到 backups/latest，請先執行 bash scripts/backup.sh，或指定 JSON 檔" >&2
    exit 1
  fi
  STAMP="$(cat backups/latest)"
  set -- backups/sport-day-"$STAMP"-*.json
fi

OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT
./node_modules/.bin/esbuild scripts/lib/check-schema.ts --bundle --platform=node --format=esm \
  --outfile="$OUT_DIR/check-schema.mjs" --log-level=warning
node "$OUT_DIR/check-schema.mjs" "$@"
