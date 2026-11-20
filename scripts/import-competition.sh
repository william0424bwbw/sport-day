#!/usr/bin/env bash
# 把備份的選手名單／抽籤／成績寫回單一專案（透過 Worker API，需要 .env 的 ADMIN_TOKEN）
#   bash scripts/import-competition.sh <專案> <roster|draws|results> <備份.json>
#   例：bash scripts/import-competition.sh school-sports-115 results backups/sport-day-20261120-080000-school-sports-115-results.json
# 步驟：檢查檔案 → 先備份目前全部資料（backup.sh）→ 列出會改什麼（不寫入）→ 輸入專案代碼確認 → 寫入 → 讀回比對
# 只寫入和備份不同的部分。細節與限制（成績單照片不會還原、多出來的成績單位只能清空）見 docs/data-safety.md。
. "$(dirname "$0")/_env.sh"
PROJECT="${1:?用法：bash scripts/import-competition.sh <專案> <roster|draws|results> <備份.json>}"
KIND="${2:?用法：bash scripts/import-competition.sh <專案> <roster|draws|results> <備份.json>}"
FILE="${3:?用法：bash scripts/import-competition.sh <專案> <roster|draws|results> <備份.json>}"
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
: "${ADMIN_TOKEN:?請在 .env 設定 ADMIN_TOKEN}"
export WORKER_URL ADMIN_TOKEN

case "$KIND" in
  roster) LABEL="選手名單" ;;
  draws) LABEL="抽籤" ;;
  results) LABEL="成績" ;;
  *) echo "❌ 第二個參數要是 roster、draws 或 results" >&2; exit 2 ;;
esac
[ -f "$FILE" ] || { echo "❌ 找不到檔案：$FILE" >&2; exit 2; }

echo "▶ 檢查備份檔"
node scripts/lib/competition.mjs summary "$KIND" "$FILE"
case "$(basename "$FILE")" in
  *"-$PROJECT-$KIND.json") ;;
  *) echo "⚠ 檔名看起來不是「$PROJECT」的 $KIND 備份（應為 sport-day-<時間>-$PROJECT-$KIND.json），請確認沒有選錯檔案" ;;
esac

echo "▶ 寫入前先備份目前的資料"
bash scripts/backup.sh
STAMP="$(cat backups/latest)"

echo "▶ 預覽會改什麼（還沒寫入）"
node scripts/lib/import-competition.mjs "$PROJECT" "$KIND" "$FILE" --dry-run

printf '\n確定要把專案「%s」的%s還原成這份備份？目前的資料已備份在 backups/sport-day-%s-%s-%s.json。\n請輸入專案代碼 %s 確認：' \
  "$PROJECT" "$LABEL" "$STAMP" "$PROJECT" "$KIND" "$PROJECT"
read -r answer
[ "$answer" = "$PROJECT" ] || { echo "已取消（沒有寫入任何資料）"; exit 1; }

echo "▶ 寫入"
node scripts/lib/import-competition.mjs "$PROJECT" "$KIND" "$FILE"
cat <<MSG
✔ 已還原專案「$PROJECT」的$LABEL。
  要改回還原前的狀態：bash scripts/import-competition.sh $PROJECT $KIND backups/sport-day-$STAMP-$PROJECT-$KIND.json
MSG
