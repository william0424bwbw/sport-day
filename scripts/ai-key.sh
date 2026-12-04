#!/usr/bin/env bash
# 後台「系統 → AI 小助手」用的 Claude API 金鑰：從 .env 讀 ANTHROPIC_API_KEY，先試一次，再放到本機（.dev.vars）和／或正式網站（Worker secret）。
#   bash scripts/ai-key.sh          # 只放本機（npm run dev 用）
#   bash scripts/ai-key.sh --prod   # 本機＋正式網站
# 金鑰到 https://console.anthropic.com → API Keys 建立；建議在 Console 設每月花費上限。金鑰只放 .env、.dev.vars、Secrets，不進版控。
. "$(dirname "$0")/_env.sh"
: "${ANTHROPIC_API_KEY:?請在 .env 加一行 ANTHROPIC_API_KEY=<Claude API 金鑰>}"

echo "▶ 試一次金鑰（列出模型，不花錢）"
curl -fsS https://api.anthropic.com/v1/models?limit=1 \
  -H "x-api-key: $ANTHROPIC_API_KEY" -H 'anthropic-version: 2023-06-01' >/dev/null || {
  echo "❌ 金鑰不對或連不上" >&2; exit 1; }
echo "  ✓ 金鑰可以用"

echo "▶ 放到本機 .dev.vars"
touch .dev.vars
grep -v '^ANTHROPIC_API_KEY=' .dev.vars > .dev.vars.tmp || true
printf 'ANTHROPIC_API_KEY=%s\n' "$ANTHROPIC_API_KEY" >> .dev.vars.tmp
mv .dev.vars.tmp .dev.vars
echo "  ✓ 重新執行 npm run dev 後生效"

if [ "${1:-}" = "--prod" ]; then
  echo "▶ 存成正式網站的 Worker secret（ANTHROPIC_API_KEY）"
  printf '%s' "$ANTHROPIC_API_KEY" | $WR secret put ANTHROPIC_API_KEY
fi
echo "🎉 完成：後台「系統」頁的「AI 小助手」可以用了"
