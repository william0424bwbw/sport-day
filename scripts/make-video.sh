#!/usr/bin/env bash
# 導師使用介紹影片（手機版、電腦版 MP4）：旁白配音 → 自動操作錄影 → 合成。說明見 docs/video.md
#   bash scripts/make-video.sh
# 可調整（環境變數）：
#   VOICE=Yating|Zhiwei|Hanhan（預設 Yating）  RATE=語速（預設 1.1）
#   VIDEO_OUT=輸出資料夾（預設 桌面/運動會導師介紹影片）
#   BACKUP_STAMP=用哪一次備份（預設 backups/latest）
# 旁白稿：tests/video/narration.json；錄影動作：tests/video/teacher-intro.spec.ts
# 資料：正式版的賽程與名單＋練習場的抽籤與成績（都從 backups/ 讀），在本機獨立資料庫錄影，不會動到正式版。
# 需要：Windows（中文語音用 Windows 內建的 Yating／Zhiwei／Hanhan）、本機 Chrome；ffmpeg 第一次執行時自動下載到 .cache/。
set -euo pipefail
cd "$(dirname "$0")/.."
cd "$(pwd -W 2>/dev/null || pwd)" # Windows：用大寫磁碟代號的路徑（小寫 c:/ 會讓 Node 工具載入兩份模組）
if [ -f .env ]; then set -a; . ./.env; set +a; fi

VOICE="${VOICE:-Yating}"
RATE="${RATE:-1.1}"
PROJECT=school-sports-115
WORKER_URL="${WORKER_URL:-https://sport-day.teacherbear.workers.dev}"
WORK="$(pwd)/.cache/video"
TOOLS="$(pwd)/.cache/video-tools"
STAMP="${BACKUP_STAMP:-$(cat backups/latest)}"
DESKTOP="$(powershell.exe -NoProfile -Command "[Environment]::GetFolderPath('Desktop')" | tr -d '\r')"
OUT="${VIDEO_OUT:-$(cygpath -m "$DESKTOP")/運動會導師介紹影片}"

echo "▶ 準備 ffmpeg"
FFMPEG="${FFMPEG:-$TOOLS/node_modules/ffmpeg-static/ffmpeg.exe}"
if [ ! -f "$FFMPEG" ]; then
  mkdir -p "$TOOLS"
  [ -f "$TOOLS/package.json" ] || (cd "$TOOLS" && npm init -y >/dev/null)
  (cd "$TOOLS" && npm install --no-audit --no-fund ffmpeg-static@5.2.0 >/dev/null)
fi
[ -f "$FFMPEG" ] || { echo "❌ 找不到 ffmpeg：$FFMPEG" >&2; exit 1; }

echo "▶ 準備資料（備份 $STAMP）"
rm -rf "$WORK"
mkdir -p "$WORK/data" "$WORK/audio" "$WORK/out"
B="backups/sport-day-$STAMP-$PROJECT"
for f in "$B.json" "$B-roster.json" "$B-practice-draws.json" "$B-practice-results.json"; do
  [ -f "$f" ] || { echo "❌ 找不到備份 $f（先執行 bash scripts/backup.sh）" >&2; exit 1; }
done
cp "$B.json" "$WORK/data/schedule.json"
cp "$B-roster.json" "$WORK/data/roster.json"
cp "$B-practice-draws.json" "$WORK/data/draws.json"
cp "$B-practice-results.json" "$WORK/data/results.json"
# 校園地圖：從正式版下載第一張（大家都能看的公開網址）
MAP_ID="$(curl -fsS "$WORKER_URL/api/projects/$PROJECT/base-maps" | node -e "const m=JSON.parse(require('fs').readFileSync(0,'utf8')).maps;if(!m.length){console.error('正式版還沒有校園地圖');process.exit(1)}process.stdout.write(m[0].id)")"
curl -fsS "$WORKER_URL/api/projects/$PROJECT/base-maps/$MAP_ID" -o "$WORK/data/map.png"

echo "▶ 旁白配音（$VOICE，語速 $RATE）"
# PowerShell 程式用 -EncodedCommand 傳（-Command - 從標準輸入讀時，多行的區塊不會執行、也不報錯）
TTS_PS="$(cat <<'PS'
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
$syn = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -like "*$env:VOICE*" } | Select-Object -First 1
if (-not $voice) { throw "找不到語音 $env:VOICE" }
$syn.Voice = $voice
$syn.Options.SpeakingRate = [double]$env:RATE
$lines = [System.IO.File]::ReadAllText($env:NARRATION, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
foreach ($l in $lines) {
  $stream = Wait-Op ($syn.SynthesizeTextToStreamAsync($l.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $n = [uint32]$stream.Size; $null = Wait-Op ($reader.LoadAsync($n)) ([uint32])
  $bytes = New-Object byte[] $n; $reader.ReadBytes($bytes)
  [System.IO.File]::WriteAllBytes((Join-Path $env:VIDEO_WORK "audio\$($l.id).wav"), $bytes)
}
PS
)"
VIDEO_WORK="$(cygpath -w "$WORK")" NARRATION="$(cygpath -w "$(pwd)/tests/video/narration.json")" VOICE="$VOICE" RATE="$RATE" \
  powershell.exe -NoProfile -NonInteractive -EncodedCommand "$(printf '%s' "$TTS_PS" | iconv -f utf-8 -t utf-16le | base64 -w0)"
WAVS="$(find "$WORK/audio" -name '*.wav' | wc -l)"
[ "$WAVS" -gt 0 ] || { echo "❌ 配音失敗（沒有產生 WAV 檔）" >&2; exit 1; }
# 每段旁白秒數（讀 WAV 檔頭）
node -e "
const fs=require('fs'),path=require('path');const dir=process.argv[1];const out={};
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.wav'))){
  const b=fs.readFileSync(path.join(dir,f));const rate=b.readUInt32LE(28);let p=12,data=0;
  while(p<b.length-8){const id=b.toString('ascii',p,p+4),sz=b.readUInt32LE(p+4);if(id==='data'){data=sz;break}p+=8+sz}
  out[f.slice(0,-4)]=+(data/rate).toFixed(2);
}
fs.writeFileSync(path.join(dir,'durations.json'),JSON.stringify(out));
console.log('  旁白共',Object.values(out).reduce((a,b)=>a+b,0).toFixed(0),'秒（含電腦版另外兩句）');" "$WORK/audio"

echo "▶ 錄影（本機獨立資料庫，約 5 分鐘）"
VIDEO_DIR="$WORK" npx --no-install playwright test --config playwright.video.config.ts

echo "▶ 合成 MP4"
mkdir -p "$OUT"
node scripts/lib/video-compose.mjs "$WORK" mobile "$FFMPEG" "$OUT/導師介紹-手機版.mp4"
node scripts/lib/video-compose.mjs "$WORK" desktop "$FFMPEG" "$OUT/導師介紹-電腦版.mp4"
echo "🎉 完成：$OUT"
