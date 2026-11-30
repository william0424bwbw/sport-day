// 把 tests/video/teacher-intro.spec.ts 錄的畫面（JPEG + 時間戳）與旁白（WAV）合成 MP4（由 scripts/make-video.sh 呼叫）
// node scripts/lib/video-compose.mjs <VIDEO_DIR> <mobile|desktop> <ffmpeg> <輸出.mp4>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [dir, layout, ff, out] = process.argv.slice(2);
const t = JSON.parse(fs.readFileSync(path.join(dir, 'out', `${layout}-timeline.json`), 'utf8'));
const frameDir = path.join(dir, 'out', `${layout}-frames`);
const total = (t.end - t.t0) / 1000;
// 畫面：每一格顯示到下一格出現為止（第一格從 0 開始）
let list = '';
const fr = t.frames;
for (let i = 0; i < fr.length; i++) {
  const start = i === 0 ? 0 : (fr[i].ts - t.t0) / 1000;
  const end = i + 1 < fr.length ? (fr[i + 1].ts - t.t0) / 1000 : total;
  const d = Math.max(0.001, end - start);
  list += `file '${path.join(frameDir, fr[i].file).split(path.sep).join('/')}'\nduration ${d.toFixed(4)}\n`;
}
list += `file '${path.join(frameDir, fr[fr.length - 1].file).split(path.sep).join('/')}'\n`;
const listFile = path.join(dir, 'out', `${layout}-frames.txt`);
fs.writeFileSync(listFile, list);
// 旁白：每段依開始時間延遲後混在一起
const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile];
const filters = [];
t.timeline.forEach((s, i) => {
  args.push('-i', path.join(dir, 'audio', `${s.id}.wav`));
  const ms = Math.max(0, Math.round(s.at + 250));
  filters.push(`[${i + 1}:a]aresample=48000,adelay=${ms}|${ms}[a${i}]`);
});
filters.push(`${t.timeline.map((_, i) => `[a${i}]`).join('')}amix=inputs=${t.timeline.length}:normalize=0,apad[aout]`);
filters.push(`[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p[vout]`);
args.push('-filter_complex', filters.join(';'), '-map', '[vout]', '-map', '[aout]', '-t', total.toFixed(2),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out);
execFileSync(ff, args, { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`${layout}: ${fr.length} 格、${total.toFixed(1)} 秒 → ${out}`);
