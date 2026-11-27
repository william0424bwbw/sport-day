// 練習場的模擬時間同步：雲端設定 settings.simClock ⇄ 這台裝置的 session.clock。
// - 雲端有變（自己或別台的管理者改了）→ 套用到這台（所有人看到同一個時間、日期）
// - 管理者調整（changeSimClock）→ 先改這台，再存到雲端
// 只有練習場有模擬時間；正式專案一律用真實時間（session.setClock 會擋）。
import { isPracticeId } from '@shared/practice';
import { AUTOPLAY_LAST_MIN, simClockOf, simMinAt, type SimClock } from '@shared/simClock';
import type { ClockState } from './contracts';
import { useProject } from './project';
import { applySyncedClock, useSession } from './session';

/** session.clock → 存到雲端的樣子 */
export function toSimClock(c: ClockState): SimClock {
  return {
    on: c.mode === 'sim',
    min: c.autoplay && c.playAt !== null ? c.playFrom : c.simMin,
    ...(c.simDate ? { date: c.simDate } : {}),
    ...(c.autoplay && c.playAt !== null ? { playAt: c.playAt } : {}),
  };
}

/** 雲端的模擬時間 → session.clock 的修改 */
export function clockPatchOf(sim: SimClock | null, nowMs: number): Partial<ClockState> {
  if (!sim || !sim.on) return { mode: 'real', autoplay: false, simDate: sim?.date ?? null, ...(sim ? { simMin: sim.min } : {}) };
  const simDate = sim.date ?? null;
  if (!sim.playAt) return { mode: 'sim', autoplay: false, simMin: sim.min, simDate };
  const min = simMinAt(sim, nowMs);
  // 快轉已經跑到底：停在最後一格
  if (min >= AUTOPLAY_LAST_MIN) return { mode: 'sim', autoplay: false, simMin: AUTOPLAY_LAST_MIN, simDate };
  return { mode: 'sim', autoplay: true, simMin: min, simDate, playAt: sim.playAt, playFrom: sim.min };
}

const same = (a: SimClock | null, b: SimClock | null) => JSON.stringify(a) === JSON.stringify(b);

let applied: SimClock | null | undefined;

function applyFromSettings() {
  const { projectId } = useSession.getState();
  if (!isPracticeId(projectId)) return;
  const { settings, loaded } = useProject.getState();
  // 雲端資料還沒載入：先不動（不要把這台改回真實時間又改回來）
  if (!loaded) return;
  const sim = simClockOf(settings);
  if (applied !== undefined && same(applied, sim)) return;
  applied = sim;
  // 這台現在的狀態已經和雲端一樣（自己剛改的）：不用再套
  if (same(toSimClock(useSession.getState().clock), sim ?? { on: false, min: useSession.getState().clock.simMin })) return;
  applySyncedClock(clockPatchOf(sim, Date.now()));
}

let started = false;

/** 開始同步（App 啟動時呼叫一次） */
export function startSimClockSync(): void {
  if (started) return;
  started = true;
  useProject.subscribe((s, prev) => {
    if (s.settings !== prev.settings || s.loaded !== prev.loaded) applyFromSettings();
  });
  useSession.subscribe((s, prev) => {
    if (s.projectId !== prev.projectId) {
      applied = undefined;
      applyFromSettings();
    }
  });
  applyFromSettings();
}

/**
 * 管理者調整模擬時間：這台先改，再存到雲端（所有裝置跟著改）。
 * 不是管理者時只改這台（下次雲端有變會被蓋掉）。
 */
export function changeSimClock(patch: Partial<ClockState>, canSave: boolean): void {
  useSession.getState().setClock(patch);
  const { projectId, clock } = useSession.getState();
  if (!canSave || !isPracticeId(projectId)) return;
  const next = toSimClock(clock);
  applied = next;
  useProject.getState().updateSettings({ simClock: next });
}
