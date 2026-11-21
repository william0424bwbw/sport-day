// 版本紀錄還原用的純函式（元件在 components/settings/VersionHistory.tsx）
import type { Attachment, ProjectData } from '@shared/types';
import type { SnapshotReason } from '../services/api';

export const REASON_LABEL: Record<SnapshotReason, string> = {
  write: '存檔',
  initial: '啟用版本紀錄前的資料',
  conflict: '沒有存入的修改（同時編輯）',
};

/**
 * 版本紀錄的附件內容萬一找不到（只剩檔名）時（存在 R2 的附件有 key，不算找不到），
 * 還原時用目前資料裡同一筆賽程、同檔名的附件補回；找不到的附件就不還原（避免留下打不開的空附件）。
 * 回傳補好的資料，以及沒辦法補回的附件數。
 */
export function fillOmittedAttachments(snapshot: ProjectData, current: ProjectData): { data: ProjectData; missing: number } {
  const currentById = new Map(current.events.map((e) => [e.id, e.attachments ?? []]));
  let missing = 0;
  const events = snapshot.events.map((ev) => {
    const list = ev.attachments ?? [];
    const hasContent = (a: Attachment) => Boolean(a.dataUrl || a.key);
    if (list.every(hasContent)) return ev;
    const pool = currentById.get(ev.id) ?? [];
    const attachments: Attachment[] = [];
    for (const a of list) {
      if (hasContent(a)) {
        attachments.push(a);
        continue;
      }
      const found = pool.find((c) => c.name === a.name && hasContent(c));
      if (found) attachments.push({ ...a, ...(found.key ? { key: found.key } : { dataUrl: found.dataUrl }) });
      else missing++;
    }
    return { ...ev, attachments };
  });
  return { data: { ...snapshot, events }, missing };
}
