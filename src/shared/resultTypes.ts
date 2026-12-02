// 成績登錄的共用型別與格式（前端、Worker 共用；設計見 docs/results.md）
import { BIG_RELAY, CLASS_RELAY } from './draw';
import { ITEM_NAMES } from './roster';

export type Round = 'heat' | 'final';
export type ResultGender = '男' | '女' | '全';
export type ResultStatus = '' | 'DNS' | 'DNF' | 'DQ';

export const RESULT_ITEMS = [...ITEM_NAMES, CLASS_RELAY, BIG_RELAY] as const;
export type ResultItem = (typeof RESULT_ITEMS)[number];

/** 狀態的中文 */
export const STATUS_LABELS: Record<Exclude<ResultStatus, ''>, string> = { DNS: '棄權', DNF: '未完成', DQ: '犯規' };

export interface ResultRow {
  /** 個人：名單 id（601-60M-男-1）；接力、大隊接力：班級-項目-性別（601-4×100接力-女） */
  key: string;
  classCode: string;
  heat: number | null;
  lane: number | null;
  /** 照紙本輸入的成績原字；空字串 = 還沒有 */
  mark: string;
  status: ResultStatus;
  /** 手動指定名次（同分時由管理者決定）；null = 依成績自動 */
  place: number | null;
}

export interface ResultPhoto {
  id: string;
  size: number;
  createdAt: number;
}

export interface ResultUnit {
  /** 年級-項目-性別-輪次，例 6-60M-男-heat */
  id: string;
  status: 'draft' | 'published';
  ruleId: string | null;
  qualifyN: number | null;
  rows: ResultRow[];
  photos: ResultPhoto[];
  updatedAt: number;
  updatedBy: 'record' | 'admin';
  publishedAt: number | null;
  /**
   * 決賽道次公布給所有人的時間（管理者按「公布決賽道次」；null = 還沒公布，導師看不到組道）。
   * 只有決賽單位會用；舊版伺服器沒有這個欄位。見 docs/results.md「決賽抽籤與公布道次」。
   */
  lanesPublishedAt?: number | null;
}

const ITEM_ALT = RESULT_ITEMS.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
export const UNIT_ID_RE = new RegExp(`^([1-6])-(${ITEM_ALT})-(男|女|全)-(heat|final)$`);

export const unitIdOf = (grade: number, item: string, gender: ResultGender, round: Round) => `${grade}-${item}-${gender}-${round}`;

export function parseUnitId(id: string): { grade: number; item: ResultItem; gender: ResultGender; round: Round } | null {
  const m = UNIT_ID_RE.exec(id);
  if (!m) return null;
  return { grade: Number(m[1]), item: m[2] as ResultItem, gender: m[3] as ResultGender, round: m[4] as Round };
}

/** 一個單位最多幾列 */
export const MAX_RESULT_ROWS = 200;
/** 照片大小上限（前端先縮小再上傳） */
export const MAX_PHOTO_BYTES = 1_500_000;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** 預賽晉級人數預設 */
export const DEFAULT_QUALIFY_N = 6;
