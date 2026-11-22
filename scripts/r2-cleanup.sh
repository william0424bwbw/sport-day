#!/usr/bin/env bash
# 清理 R2 裡沒有被用到的附件（道次表／選手名單；docs/attachments-r2.md）
#   bash scripts/r2-cleanup.sh                      只列出（預設，不刪除）
#   bash scripts/r2-cleanup.sh --apply              刪除
#   bash scripts/r2-cleanup.sh --min-age-days 60    只算上傳超過 60 天的（預設 30）
# 「沒有被用到」= 所有專案（含練習場）的目前賽程、所有版本紀錄（含沒有存入的修改）都沒有引用。
# 剛上傳的附件可能是某台裝置離線時加的、還沒存檔，所以只刪上傳超過 N 天的。
# 刪除前請先 bash scripts/backup.sh（會下載全部附件到 backups/attachments/）。
. "$(dirname "$0")/_env.sh"
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
: "${ADMIN_TOKEN:?請在 .env 設定 ADMIN_TOKEN}"
WORKER_URL="$WORKER_URL" ADMIN_TOKEN="$ADMIN_TOKEN" node scripts/lib/attachments.mjs cleanup "$@"
