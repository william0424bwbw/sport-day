#!/usr/bin/env bash
# 日常部署（每一步失敗都會立刻停止，不會改到正式資料）：
#   1. 測試（SKIP_TESTS=1 可跳過）
#   2. 備份正式資料（SQL + 每個專案的 JSON），並用寫入規則檢查（scripts/check-schema.sh）
#   3. 用剛才的備份在本機預演資料庫改版，確認沒有資料減少
#   4. 建置 → 確認附件用的 R2 bucket（沒有就建立）→ 套用 D1 migrations → 部署 Worker → 同步 ADMIN_TOKEN secret
#   5. 部署後重新讀取每個專案，和部署前的 JSON 比對（賽程完全相同；名單、抽籤、成績比對筆數與內容雜湊）
. "$(dirname "$0")/_env.sh"
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
export WORKER_URL

if [ "${SKIP_TESTS:-}" != "1" ]; then
  echo "▶ 測試（跳過端對端測試）"
  bash scripts/test.sh --quick
fi

echo "▶ 部署前備份"
bash scripts/backup.sh
STAMP="$(cat backups/latest)"

echo "▶ 用寫入規則檢查正式資料（規則收緊後現有資料仍要過得了，不然老師會存不了檔）"
bash scripts/check-schema.sh backups/sport-day-"$STAMP"-*.json

echo "▶ 預演資料庫改版（用正式資料的備份，在本機執行）"
node scripts/lib/rehearse-migrations.mjs "backups/sport-day-$STAMP.sql" 2>&1 | grep -v ExperimentalWarning

echo "▶ 建置前端"
bash scripts/build.sh

# wrangler.jsonc 綁定了 R2 bucket：bucket 不存在時 wrangler deploy 會失敗，所以先確認（可以重複執行）
echo "▶ 確認附件用的 R2 bucket"
bash scripts/r2-bucket.sh

echo "▶ 套用 D1 migrations"
$WR d1 migrations apply sport-day-db --remote

echo "▶ 部署 Worker"
$WR deploy

if [ -n "${ADMIN_TOKEN:-}" ]; then
  echo "▶ 同步 ADMIN_TOKEN secret"
  printf '%s' "$ADMIN_TOKEN" | $WR secret put ADMIN_TOKEN
fi

echo "▶ 部署後檢查資料"
FAILED=0
for before in backups/sport-day-"$STAMP"-*.json; do
  [ -e "$before" ] || continue
  case "$before" in *-roster.json | *-draws.json | *-results.json) continue ;; esac
  id="${before#backups/sport-day-$STAMP-}"
  id="${id%.json}"
  after="$(mktemp)"
  curl -fsS "$WORKER_URL/api/projects/$id" -o "$after"
  if node scripts/lib/compare-json.mjs "$before" "$after"; then
    echo "  ✔ $id 資料與部署前相同"
  else
    echo "  ⚠ $id 資料與部署前不同（可能是部署期間有人存檔，或資料庫改版改變了資料）"
    FAILED=1
  fi
  rm -f "$after"

  # 名單、抽籤、成績（backup.sh 有匯出才比對）
  for kind in roster draws results; do
    cbefore="backups/sport-day-$STAMP-$id-$kind.json"
    [ -e "$cbefore" ] || continue
    after="$(mktemp)"
    if curl -fsS "$WORKER_URL/api/projects/$id/$kind" -H "Authorization: Bearer ${ADMIN_TOKEN:-}" -o "$after" &&
      node scripts/lib/competition.mjs compare "$kind" "$cbefore" "$after"; then
      echo "  ✔ $id 的 $kind 與部署前相同"
    else
      echo "  ⚠ $id 的 $kind 與部署前不同（可能是部署期間有人修改，或資料庫改版改變了資料）"
      FAILED=1
    fi
    rm -f "$after"
  done
done

if [ "$FAILED" = 1 ]; then
  cat <<MSG

⚠ 請確認上面的差異。如果資料不對，可以用以下任一方式還原（詳見 docs/data-safety.md）：
  - 網頁「設定 → 版本紀錄」選部署前的版本還原
  - bash scripts/import-json.sh backups/sport-day-$STAMP-<專案>.json <專案>
  - 名單／抽籤／成績：bash scripts/import-competition.sh <專案> <roster|draws|results> backups/sport-day-$STAMP-<專案>-<種類>.json
  - bash scripts/restore-time.sh <部署前的時間>（D1 Time Travel，整個資料庫回到該時間）
MSG
  exit 1
fi
echo "🎉 部署完成，資料檢查通過（部署前備份：backups/sport-day-$STAMP.*）"
