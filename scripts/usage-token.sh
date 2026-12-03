#!/usr/bin/env bash
# 後台「系統 → 用量」用的 Cloudflare 統計 token：從 .env 讀 CF_ANALYTICS_TOKEN，先試查一次，再存成 Worker secret。
#   bash scripts/usage-token.sh
# token 要另外建一把「只能讀統計」的（不要用部署用的 CLOUDFLARE_API_TOKEN）：
#   Cloudflare → My Profile → API Tokens → Create Token → Create Custom Token
#   Permissions 只加：Account → Account Analytics → Read；Account Resources 選自己的帳號
# 帳號代碼沿用 .env 的 CLOUDFLARE_ACCOUNT_ID（存成 secret CF_ACCOUNT_ID）。
. "$(dirname "$0")/_env.sh"
: "${CF_ANALYTICS_TOKEN:?請在 .env 加一行 CF_ANALYTICS_TOKEN=<只能讀統計的 token>}"

echo "▶ 試查一次統計（今天的 Worker 請求數）"
TODAY="$(date -u +%Y-%m-%d)"
QUERY='{"query":"query($a: string!, $d: Date!) { viewer { accounts(filter: {accountTag: $a}) { workersInvocationsAdaptive(limit: 100, filter: {date_geq: $d}) { sum { requests } dimensions { scriptName } } } } }","variables":{"a":"'"$CLOUDFLARE_ACCOUNT_ID"'","d":"'"$TODAY"'"}}'
RES="$(curl -fsS https://api.cloudflare.com/client/v4/graphql \
  -H "Authorization: Bearer $CF_ANALYTICS_TOKEN" -H 'Content-Type: application/json' --data "$QUERY")" || {
  echo "❌ 查詢失敗：token 不對或沒有 Account Analytics: Read 權限" >&2; exit 1; }
if printf '%s' "$RES" | grep -q '"errors":\[{'; then
  echo "❌ 統計 API 回錯誤：$RES" >&2; exit 1
fi
echo "  ✓ 查得到（$(printf '%s' "$RES" | grep -o '"requests":[0-9]*' | head -3 | tr '\n' ' ')…）"

echo "▶ 存成 Worker secret（CF_ANALYTICS_TOKEN、CF_ACCOUNT_ID）"
printf '%s' "$CF_ANALYTICS_TOKEN" | $WR secret put CF_ANALYTICS_TOKEN
printf '%s' "$CLOUDFLARE_ACCOUNT_ID" | $WR secret put CF_ACCOUNT_ID
echo "🎉 完成：後台「系統」頁的「用量」會在 5 分鐘內出現數字"
