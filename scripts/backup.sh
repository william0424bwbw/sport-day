#!/usr/bin/env bash
# 備份正式資料到 backups/（不進版控），每次產生：
#   sport-day-<時間>.sql             整個資料庫（D1 匯出）：給部署前預演、封存用
#   sport-day-<時間>-<專案>.json     每個專案的賽程 JSON：可以直接用 import-json.sh 或網頁「匯入」還原
#   sport-day-<時間>-<專案>-roster.json   選手名單（管理者讀的全名）  ┐ 用 import-competition.sh 還原
#   sport-day-<時間>-<專案>-draws.json    抽籤結果                    │ （需要 .env 的 ADMIN_TOKEN；
#   sport-day-<時間>-<專案>-results.json  成績（含未公布、照片清單）  ┘   沒設定時只警告、不匯出）
#   sport-day-<時間>-<專案>-photos/       成績單照片（設定 BACKUP_PHOTOS=1 才下載；照片也在 SQL 備份裡）
#   attachments/<專案>/<附件 id>          道次表／選手名單附件（R2；不在 SQL 備份裡）。需要 ADMIN_TOKEN；
#                                         同一個附件 id 的內容不會變，已經下載過的略過（每次只下載新的），index.json 記錄類型與檔名
# 這些檔案含學生姓名：backups/ 不進版控，也不要傳給別人。
# 設定 BACKUP_MIRROR_DIR（.env）時，會再複製一份到該資料夾（例如 OneDrive），電腦壞掉也還在。
# 最新一次的時間戳記寫在 backups/latest（deploy.sh 會用到）
. "$(dirname "$0")/_env.sh"
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
SQL="backups/sport-day-$STAMP.sql"

COMPETITION=0
if [ -n "${ADMIN_TOKEN:-}" ]; then
  if curl -fsS "$WORKER_URL/api/auth" -H "Authorization: Bearer $ADMIN_TOKEN" | grep -q '"admin":true'; then
    COMPETITION=1
  else
    echo "❌ .env 的 ADMIN_TOKEN 和正式網站的管理者密碼不同，無法備份名單／抽籤／成績" >&2
    exit 1
  fi
else
  echo "⚠ .env 沒有 ADMIN_TOKEN：這次只備份 SQL 與賽程，不匯出名單／抽籤／成績的 JSON"
fi

echo "▶ 匯出整個資料庫"
$WR d1 export sport-day-db --remote --output "$SQL" >/dev/null
[ -s "$SQL" ] || { echo "❌ SQL 備份是空的：$SQL" >&2; exit 1; }

echo "▶ 匯出每個專案的賽程 JSON"
FILES=("$SQL")
PROJECTS="$(node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(':memory:');
db.exec(require('fs').readFileSync(process.argv[1], 'utf8'));
for (const r of db.prepare('SELECT id FROM projects ORDER BY id').all()) console.log(r.id);
" "$SQL" 2>/dev/null)"
for id in $PROJECTS; do
  JSON="backups/sport-day-$STAMP-$id.json"
  curl -fsS "$WORKER_URL/api/projects/$id" -o "$JSON"
  node -e "
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const [jsonFile, sqlFile, id] = process.argv.slice(1);
const d = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
if (!d || !Array.isArray(d.events)) throw new Error('JSON 內容不正確');
// 和 SQL 備份比對筆數，確認兩份備份一致
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(sqlFile, 'utf8'));
const n = db.prepare('SELECT COUNT(*) AS n FROM events WHERE project_id = ?').get(id).n;
if (n !== d.events.length) throw new Error('JSON 有 ' + d.events.length + ' 筆賽程，SQL 有 ' + n + ' 筆，備份期間可能有人存檔，請再備份一次');
console.log('  ' + id + '：' + d.venues.length + ' 場地、' + d.dates.length + ' 比賽日、' + d.events.length + ' 賽程');
" "$JSON" "$SQL" "$id" 2>&1 | grep -v ExperimentalWarning
  FILES+=("$JSON")

  if [ "$COMPETITION" = 1 ]; then
    for kind in roster draws results; do
      curl -fsS "$WORKER_URL/api/projects/$id/$kind" -H "Authorization: Bearer $ADMIN_TOKEN" -o "backups/sport-day-$STAMP-$id-$kind.json"
      FILES+=("backups/sport-day-$STAMP-$id-$kind.json")
    done
    node scripts/lib/competition.mjs backup-check "$SQL" "$id"       "backups/sport-day-$STAMP-$id-roster.json" "backups/sport-day-$STAMP-$id-draws.json" "backups/sport-day-$STAMP-$id-results.json"       2>&1 | grep -v ExperimentalWarning
    if [ "${BACKUP_PHOTOS:-}" = "1" ]; then
      PHOTOS="backups/sport-day-$STAMP-$id-photos"
      node scripts/lib/competition.mjs download-photos "backups/sport-day-$STAMP-$id-results.json" "$id" "$PHOTOS"
      [ -d "$PHOTOS" ] && FILES+=("$PHOTOS")
    fi
  fi
done

if [ "$COMPETITION" = 1 ]; then
  echo "▶ 備份附件（R2）"
  WORKER_URL="$WORKER_URL" ADMIN_TOKEN="$ADMIN_TOKEN" node scripts/lib/attachments.mjs backup backups/attachments
  if [ -d backups/attachments ]; then FILES+=("backups/attachments"); fi
fi

echo "$STAMP" > backups/latest

if [ -n "${BACKUP_MIRROR_DIR:-}" ]; then
  mkdir -p "$BACKUP_MIRROR_DIR"
  cp -r "${FILES[@]}" "$BACKUP_MIRROR_DIR/"
  echo "  另存一份到 $BACKUP_MIRROR_DIR"
fi
echo "✔ 已備份：${FILES[*]}"
