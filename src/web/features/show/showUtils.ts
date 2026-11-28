// 抽籤展示（投影用）共用的小工具：全螢幕、減少動態效果、滾動數字、音效。
// 決賽抽籤（results/FinalDrawShow.tsx）和一鍵抽籤（competition/HeatDrawShow.tsx）共用。
import { useEffect, useState } from 'react';

export const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** 全螢幕（失敗或不支援就忽略） */
export function toggleFullscreen() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  } catch {
    // 不支援全螢幕：忽略
  }
}

/** 滾動中每 80 毫秒換一個隨機數字（1～max） */
export function useRollingNumber(active: boolean, max: number): number {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setN(1 + Math.floor(Math.random() * Math.max(1, max))), 80);
    return () => window.clearInterval(t);
  }, [active, max]);
  return n;
}

// ---- 音效（用瀏覽器合成，不用下載音檔；不支援就安靜） ----
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, startSec: number, durSec: number, volume: number) {
  const a = audio();
  if (!a) return;
  try {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const t0 = a.currentTime + startSec;
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
    osc.connect(gain).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + durSec + 0.02);
  } catch {
    // 播放失敗：忽略
  }
}

/** 滾動中的「滴」 */
export const playTick = () => tone(880, 0, 0.05, 0.08);
/** 揭曉的「叮咚」 */
export const playReveal = () => {
  tone(660, 0, 0.25, 0.2);
  tone(990, 0.12, 0.45, 0.2);
};
/** 解鎖音效（瀏覽器規定要在使用者按按鈕時先建立） */
export const unlockSound = () => void audio();
