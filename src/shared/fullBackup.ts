// 一鍵備份（src/worker/fullBackup.ts）前端、Worker 共用的型別與文字
export const BACKUP_REASONS = ['manual', 'clear-all', 'clear-grade', 'redraw'] as const;
export type BackupReason = (typeof BACKUP_REASONS)[number];

export const BACKUP_REASON_LABELS: Record<BackupReason, string> = {
  manual: '手動備份',
  'clear-all': '清空全部年級前自動備份',
  'clear-grade': '清空年級前自動備份',
  redraw: '重抽前自動備份',
};

export interface BackupSummary {
  events: number;
  roster: number;
  draws: number;
  results: number;
}

export interface BackupMeta {
  name: string;
  createdAt: number;
  size: number;
  reason: BackupReason;
  summary: BackupSummary | null;
}
