#!/usr/bin/env bash
# 確認附件用的 R2 bucket 存在，沒有就建立（可以重複執行；deploy.sh 每次部署前都會執行）
# bucket 名稱要和 wrangler.jsonc 的 r2_buckets 一致。見 docs/attachments-r2.md
. "$(dirname "$0")/_env.sh"
BUCKET="${R2_BUCKET:-sport-day-attachments}"

if $WR r2 bucket info "$BUCKET" >/dev/null 2>&1; then
  echo "  ✔ R2 bucket $BUCKET 已存在"
  exit 0
fi

echo "  建立 R2 bucket $BUCKET"
if ! OUT="$($WR r2 bucket create "$BUCKET" 2>&1)"; then
  echo "$OUT" >&2
  # 已經存在（例如上一步 info 因為網路暫時失敗）：當作成功
  if echo "$OUT" | grep -qi 'already exists'; then
    echo "  ✔ R2 bucket $BUCKET 已存在"
    exit 0
  fi
  cat >&2 <<MSG
❌ 建立 R2 bucket 失敗。常見原因：
  - 這個 Cloudflare 帳號還沒啟用 R2（第一次使用 R2 要先在帳號啟用一次）
  - .env 的 CLOUDFLARE_API_TOKEN 沒有 R2 權限（需要「Workers R2 Storage：Edit」）
MSG
  exit 1
fi
echo "  ✔ 已建立 R2 bucket $BUCKET"
