// 自訂匯出的「競賽表格」清單（CustomExportPanel 的按鈕、CompetitionExport 的內容共用）
export const COMPETITION_TABLES = [
  { id: 'classRoster', label: '各班參賽名單' },
  { id: 'checkIn', label: '檢錄名單' },
  { id: 'recordSheet', label: '成績記錄表' },
  { id: 'awards', label: '頒獎名單' },
  { id: 'awardCards', label: '頒獎點名卡' },
  { id: 'awardMerge', label: '獎狀套印（Excel）' },
] as const;
export type CompetitionTableId = (typeof COMPETITION_TABLES)[number]['id'];

export const isCompetitionTable = (id: string): id is CompetitionTableId => COMPETITION_TABLES.some((t) => t.id === id);
