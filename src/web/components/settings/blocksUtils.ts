// 積木管理的純函式（名稱檢查、新受眾 id、使用中的賽程數），可在 node 環境測試
import type { Audience } from '@shared/blocks';
import type { ScheduleEvent } from '@shared/types';

/** 積木名稱最長字數（避免手機畫面被撐開） */
export const BLOCK_LABEL_MAX = 40;

/**
 * 檢查積木名稱；回傳錯誤訊息，沒有問題時回傳 null。
 * labels：目前清單的所有名稱；selfIndex：改名時自己在清單的位置（不和自己比較）
 */
export function validateBlockLabel(raw: string, labels: readonly string[], selfIndex = -1): string | null {
  const label = raw.trim();
  if (!label) return '名稱不能空白';
  if (label.length > BLOCK_LABEL_MAX) return `名稱最多 ${BLOCK_LABEL_MAX} 個字`;
  if (labels.some((l, i) => i !== selfIndex && l.trim() === label)) return `「${label}」已經有了`;
  return null;
}

/** 字串清單改名（回傳新清單；不改原陣列） */
export function renameAt(list: readonly string[], index: number, label: string): string[] {
  return list.map((x, i) => (i === index ? label.trim() : x));
}

/** 受眾改名：只改 label，id 不變（賽程依 id 連結，改名後仍然有效） */
export function renameAudience(list: readonly Audience[], id: string, label: string): Audience[] {
  return list.map((a) => (a.id === id ? { ...a, label: label.trim() } : a));
}

/**
 * 產生新的受眾 id：「aud-」+ 時間 + 亂數，與現有 id 不重複。
 * now / random 可替換，方便測試。
 */
export function newAudienceId(
  existing: readonly string[],
  now: () => number = Date.now,
  random: () => number = Math.random,
): string {
  const taken = new Set(existing);
  for (;;) {
    const id = `aud-${now().toString(36)}${Math.floor(random() * 36 ** 4).toString(36).padStart(4, '0')}`;
    if (!taken.has(id)) return id;
  }
}

/** 有幾筆賽程使用這個受眾 */
export function countAudienceUsage(events: readonly ScheduleEvent[], audienceId: string): number {
  return events.filter((e) => Array.isArray(e.audienceIds) && e.audienceIds.includes(audienceId)).length;
}
