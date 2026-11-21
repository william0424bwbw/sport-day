#!/usr/bin/env bash
# 把專案裡舊的 base64 附件（dataUrl，存在 D1）搬到 R2，改成 key（docs/attachments-r2.md）
#   bash scripts/migrate-attachments-r2.sh <專案>            只列出（預設，不上傳也不存檔）
#   bash scripts/migrate-attachments-r2.sh <專案> --apply    上傳並存檔
# 透過一般的存檔 API（帶 X-Base-Version，不會蓋掉別人的修改），搬移前的資料留在「設定 → 版本紀錄」可以還原。
# 每個檔案上傳後會讀回比對，內容一樣才換成 key；失敗的附件維持原樣。可以重複執行。
. "$(dirname "$0")/_env.sh"
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
: "${ADMIN_TOKEN:?請在 .env 設定 ADMIN_TOKEN}"
PROJECT="${1:?用法: migrate-attachments-r2.sh <專案> [--apply]}"
shift
WORKER_URL="$WORKER_URL" ADMIN_TOKEN="$ADMIN_TOKEN" node scripts/lib/attachments.mjs migrate "$PROJECT" "$@"
