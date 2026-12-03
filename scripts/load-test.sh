#!/usr/bin/env bash
# 壓力測試：模擬 N 台裝置開著成績頁、管理者定時公布成績，量回應時間、錯誤數，以及 D1 實際讀了幾列。
# 只打練習場（預設 school-sports-115-practice），不會動到正式資料；結束時會把假成績取消公布、清空。
#   bash scripts/load-test.sh                          # 20 台、5 分鐘、每 30 秒公布一項（先試跑）
#   bash scripts/load-test.sh --devices 150 --minutes 30   # 正式壓測（12/5）
#   bash scripts/load-test.sh --local http://localhost:8798 --project t-load-practice   # 打本機（不量 D1）
# 參數：--devices、--minutes、--interval（秒）、--project（要結尾 -practice）、--local <網址>
# 注意：
#   - 壓測本身會用掉 D1 讀取額度（150 台 30 分鐘約 20～50 萬列）。抽籤日、12/7 總預演、12/14～12/19 運動會期間
#     腳本會拒絕執行（真的要跑：FORCE=1）。
#   - D1 列數來自 wrangler d1 info 的「過去 24 小時」統計，有幾分鐘延遲，所以結束後會等 3 分鐘再量；
#     同時間別人在用網站也會算進去，數字是大約值。
#   - 需要 .env 的 ADMIN_TOKEN（公布成績用）。
. "$(dirname "$0")/_env.sh"
: "${ADMIN_TOKEN:?請在 .env 設定 ADMIN_TOKEN（公布成績用）}"

DEVICES=20; MINUTES=5; INTERVAL=30
PROJECT="${LOAD_PROJECT:-school-sports-115-practice}"
BASE="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
LOCAL=false
while [ $# -gt 0 ]; do
  case "$1" in
    --devices) DEVICES="$2"; shift ;;
    --minutes) MINUTES="$2"; shift ;;
    --interval) INTERVAL="$2"; shift ;;
    --project) PROJECT="$2"; shift ;;
    --local) BASE="$2"; LOCAL=true; shift ;;
    *) echo "不認得的參數：$1" >&2; exit 1 ;;
  esac
  shift
done

case "$PROJECT" in *-practice) ;; *) echo "❌ 只能打練習場（專案代碼結尾 -practice）：$PROJECT" >&2; exit 1 ;; esac

if [ "$LOCAL" = false ] && [ "${FORCE:-}" != 1 ]; then
  # 台灣日期（Git Bash 的 TZ 不會換時區，自己 +8 小時）
  TW_DAY="$(date -u -d '+8 hours' +%m%d)"
  case "$TW_DAY" in
    1202|1207|1214|1215|1216|1217|1218|1219)
      echo "❌ 今天（$TW_DAY）是抽籤／總預演／運動會的日子，不跑壓測（真的要跑：FORCE=1 bash scripts/load-test.sh …）" >&2
      exit 1 ;;
  esac
fi

rows_read() { $WR d1 info sport-day-db --json 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).rows_read_24h??'')}catch{console.log('')}})"; }

if [ "$LOCAL" = false ]; then
  echo "▶ 壓測前 D1 讀取（過去 24 小時）"
  BEFORE="$(rows_read)"; echo "  $BEFORE 列"
fi

OUT="$(mktemp)"
node tests/load/load-test.mjs --base "$BASE" --project "$PROJECT" --token "$ADMIN_TOKEN" \
  --devices "$DEVICES" --minutes "$MINUTES" --interval "$INTERVAL" --out "$OUT"

if [ "$LOCAL" = false ] && [ -n "$BEFORE" ]; then
  echo "▶ 等 3 分鐘讓 Cloudflare 統計跟上，再量 D1 讀取"
  sleep 180
  AFTER="$(rows_read)"
  node -e "
const r = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'));
const before = Number(process.argv[2]), after = Number(process.argv[3]);
const used = Math.max(0, after - before);
const perRead = r.reads ? Math.round(used / r.reads) : 0;
console.log('  壓測前 ' + before + ' → 壓測後 ' + after + '：這次大約用了 ' + used.toLocaleString() + ' 列（每次讀成績約 ' + perRead + ' 列）');
// 推算一天：每台每小時讀幾次 × 裝置數 × 6 小時
const readsPerDeviceHour = r.reads / r.devices / (r.minutes / 60);
for (const n of [75, 150, 400]) {
  const day = Math.round(readsPerDeviceHour * n * 6 * perRead);
  console.log('  推算：' + n + ' 台開 6 小時 ≈ ' + day.toLocaleString() + ' 列（免費額度 5,000,000，' + Math.round(day / 50000) + '%）');
}
console.log('  註：練習場的成績比正式少，正式運動會後段每次讀的列數會比較多（成績單位＋照片越多越多）');
" "$OUT" "$BEFORE" "$AFTER"
fi
rm -f "$OUT"
