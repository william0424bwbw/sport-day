// 司令台「現在進行」播報卡（2026-12-02 使用者要求，和大隊接力播報卡同一區）：
// 每一組比賽前，司令台照著念道次介紹：「三年級女生組100公尺 決賽 第1組」→「第 1 道 301 王小明」…念完 6 道，
// 發令就預備鳴槍（發令自己等播報念完，不用看這張卡）。念完按「介紹完」跳下一組（只記在司令台這台裝置）。
// 一組一張：名單、道次來自成績記錄表（recordSheet 的徑賽區塊）；大隊接力念顏色（紅棒・黃衣），對列接力念班級顏色。
import { BIG_RELAY, CLASS_RELAY, isTeamRelay } from './draw';
import type { BigRelayGrade } from './competition';
import { dayRelation, type DayLike } from './meetDate';
import { markWithUnit, type RecordResult } from './meetRecords';
import type { RecordSheet } from './sheets';

export interface IntroLine {
  /** 道次；對列接力、還沒排道次 = null */
  lane: number | null;
  classCode: string;
  /** 姓名（個人）、顏色（大隊接力、對列接力）；4×100 接力 = 空字串 */
  extra: string;
  /** 要抽道次但還沒抽（對列接力不抽，不算） */
  undrawn?: boolean;
  /** 決賽：預賽成績（加單位，例 8.95 秒；12/19 使用者：要看有沒有破大會紀錄）；沒有就不放 */
  heatMark?: string;
  /** 預賽成績破／平大會紀錄 */
  heatRecord?: RecordResult;
}

export interface IntroHeat {
  key: string;
  /** 三年級女生組100公尺 決賽 第1組 */
  title: string;
  lines: IntroLine[];
  /** 還不能介紹的原因（決賽還沒排道次等）；可以介紹 = null */
  note: string | null;
  /** 這個項目的大會紀錄一行（大會紀錄：8.90 秒（王小明））；沒有紀錄不放 */
  meetRecord?: string;
}

/** 大隊接力的顏色：紅棒・黃衣 */
const relayColors = (c: { baton?: string; bib?: string } | undefined) =>
  [c?.baton && `${c.baton}棒`, c?.bib && `${c.bib}衣`].filter(Boolean).join('・');

/** 4×100 接力的背心顏色（抽籤分組填的，settings.relayBibs）：紅 → 紅背心；沒填 = 空字串（12/7 使用者：道次介紹要念） */
const vestText = (c: string | undefined) => (c ? (c.endsWith('背心') ? c : `${c}背心`) : '');

/** 這筆賽程每一組的道次介紹（照記錄表的順序：女生組在前，組別由小到大） */
export function introHeats(sheets: readonly RecordSheet[], bigRelay: Record<number, BigRelayGrade> = {}): IntroHeat[] {
  const out: IntroHeat[] = [];
  for (const s of sheets) {
    if (s.kind !== 'track') continue;
    if (s.blocked) {
      out.push({ key: `${s.unitId}-blocked`, title: s.blocked.title, lines: [], note: s.blocked.reason, ...(s.meetRecord && { meetRecord: s.meetRecord }) });
      continue;
    }
    for (const b of s.blocks) {
      const lines = b.lanes
        .filter((l) => l.classCode)
        .map((l) => ({
          lane: s.item === CLASS_RELAY ? null : l.lane,
          ...(s.item !== CLASS_RELAY && l.lane === null && { undrawn: true }),
          ...(l.heatMark && { heatMark: markWithUnit(s.item, l.heatMark) }),
          ...(l.heatRecord && { heatRecord: l.heatRecord }),
          classCode: l.classCode,
          extra:
            s.item === BIG_RELAY
              ? relayColors(bigRelay[s.grade]?.colors[l.classCode])
              : s.item === CLASS_RELAY
                ? (l.color ?? '')
                : isTeamRelay(s.item)
                  ? vestText(l.color)
                  : (l.name ?? ''),
        }));
      out.push({ key: `${b.unitId}-${b.heat ?? 0}`, title: b.title, lines, note: lines.length ? null : (b.note ?? '還沒有名單'), ...(b.meetRecord && { meetRecord: b.meetRecord }) });
    }
  }
  return out;
}

/** 念的那一句：第 1 道 301 王小明（全形空白是停頓） */
export function introLineText(l: IntroLine): string {
  return [l.undrawn ? '（還沒抽道次）' : l.lane === null ? '' : `第 ${l.lane} 道`, l.classCode, l.extra].filter(Boolean).join('　');
}

export interface IntroEventLike {
  id: string;
  dateId: string;
  startMin: number;
  endMin: number;
}

/**
 * 現在進行的賽程：今天、開始前 10 分鐘到結束之間；有好幾筆時取最早開始的。
 * 都沒有時取今天下一筆（還沒開始、最早的）；今天沒有比賽 = null。
 */
export function liveIntroEvent<T extends IntroEventLike>(events: readonly T[], days: readonly DayLike[], nowMin: number, now: Date): T | null {
  const today = new Set(days.filter((d) => dayRelation(d, now) === 'today').map((d) => d.id));
  const todays = events.filter((e) => today.has(e.dateId)).sort((a, b) => a.startMin - b.startMin);
  return todays.find((e) => nowMin >= e.startMin - 10 && nowMin <= e.endMin) ?? todays.find((e) => e.startMin > nowMin) ?? null;
}
