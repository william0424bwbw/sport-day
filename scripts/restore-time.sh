#!/usr/bin/env bash
# 把整個正式資料庫還原到過去某個時間點（Cloudflare D1 Time Travel，最多 30 天內，依方案而定）
#   bash scripts/restore-time.sh 2026-11-16T18:00:00+08:00
#   bash scripts/restore-time.sh 1794823200            # Unix 秒數也可以
# 還原前會先備份目前的資料，還原錯了也能再還原回來。
# 備份失敗會停止；緊急時（例如當天 D1 額度用完、網站壞掉讀不到）可以用 FORCE=1 跳過，但「還原前的資料」就沒有備份：
#   FORCE=1 bash scripts/restore-time.sh <時間>
# 只要找回單一專案的某個版本，優先用網頁「設定 → 版本紀錄」，不需要動整個資料庫。
. "$(dirname "$0")/_env.sh"
TS="${1:?用法：bash scripts/restore-time.sh <時間，例如 2026-11-16T18:00:00+08:00>}"

echo "▶ 查詢這個時間點"
$WR d1 time-travel info sport-day-db --timestamp="$TS"

echo "▶ 還原前先備份目前的資料"
if ! bash scripts/backup.sh; then
  if [ "${FORCE:-}" = "1" ]; then
    cat >&2 <<'MSG'

!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
!! ⚠ 備份失敗，但設定了 FORCE=1，繼續還原。
!! 目前（還原前）的資料沒有新的備份：還原後若要回到現在的狀態，
!! 只能再用 restore-time.sh 回到「還原前的時間」（Time Travel 仍保留那個時間點）。
!! 請先記下現在的時間：
MSG
    date '+!!   %Y-%m-%dT%H:%M:%S%z' >&2
    echo '!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!' >&2
  else
    echo "❌ 備份失敗，停止還原（沒有改動任何資料）。確定要在沒有備份的情況下還原，請用 FORCE=1 再執行一次。" >&2
    exit 1
  fi
fi

if [ "${YES:-}" != "1" ]; then
  printf '\n確定要把整個資料庫還原到 %s？之後的所有修改都會從資料庫消失（剛才的備份仍保留）。輸入 yes 繼續：' "$TS"
  read -r answer
  [ "$answer" = "yes" ] || { echo "已取消"; exit 1; }
fi

echo "▶ 還原"
$WR d1 time-travel restore sport-day-db --timestamp="$TS"
echo "✔ 已還原。各裝置下次連線或回到畫面時會自動載入還原後的資料。"
