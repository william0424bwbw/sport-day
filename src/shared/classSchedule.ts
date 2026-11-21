// 導師的年級賽程（選了班級）：本班的領獎提醒、隱藏本班沒有晉級的決賽（純函式，畫面與測試共用）。
//   - 領獎提醒：頒獎梯次的賽程（標題有「頒獎」）底下，列出本班在這個梯次得獎的人。
//     梯次對應和頒獎名單相同（awardSlotResolver：手動指定 settings.awardSlots 優先，其次自動）；
//     名次範圍和頒獎名單相同（awardPlacesOfUnit：settings.awardPlaces → 積分規則名次數）。只用已公布的決賽成績。
//   - 隱藏決賽：有預賽的決賽，預賽已公布、本班沒有人晉級（classFinalAdvance 全部 none）時，整筆賽程不列。
import { gradeOfClass, type AwardPlacesConfig, type ScoringRule } from './competition';
import { eventRosterMatch } from './eventRoster';
import { classFinalAdvance, finalAdvanceSummary, type FinalAdvanceInput } from './finalAdvance';
import type { GradeDay } from './gradeSchedule';
import { awardPlacesOfUnit, awards, heatIdOf, isTeamItem, qualifiers, resultUnits, type UnitDef } from './results';
import { DEFAULT_QUALIFY_N, type ResultGender, type ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import { awardSlotResolver } from './sheets';
import type { Day, ScheduleEvent } from './types';

// ---- 本班領獎提醒 ----

/** 本班一筆得獎（個人一位；接力、大隊接力一隊） */
export interface ClassAward {
  unitId: string;
  item: string;
  gender: ResultGender;
  place: number;
  /** 接力、大隊接力（整隊領獎） */
  team: boolean;
  /** 個人項目對到的名單（姓名已依遮名設定處理；名單改過找不到時 null） */
  entry: RosterEntry | null;
}

export interface ClassAwardNotice {
  /** 本班在這個梯次得獎的（依項目順序、名次） */
  awards: ClassAward[];
  /** 本班有參加、但決賽成績還沒公布的項目數（預賽已公布、本班沒人晉級的不算） */
  unpublished: number;
}

export interface ClassAwardInput {
  /** 這筆賽程（不是頒獎梯次時回傳 null） */
  event: ScheduleEvent;
  classCode: string;
  /** 選手名單（伺服器已依遮名設定處理過姓名） */
  entries: RosterEntry[];
  events: ScheduleEvent[];
  days: Day[];
  /** 成績單位（只會用已公布的；草稿一律不看） */
  units: Record<string, ResultUnit>;
  rules: ScoringRule[];
  awardPlaces?: AwardPlacesConfig;
  awardSlots?: Record<string, string>;
}

/** 本班有沒有參加這個決賽單位（大隊接力全班參加；有預賽而且預賽已公布時看本班有沒有人晉級） */
function classInFinal(def: UnitDef, input: ClassAwardInput, gradeEntries: RosterEntry[], heatIds: Set<string>): boolean {
  const { classCode, units } = input;
  if (def.gender === '全') return true;
  const entered = gradeEntries.some((e) => e.classCode === classCode && e.item === def.item && e.gender === def.gender);
  if (!entered) return false;
  const heatId = heatIdOf(def);
  const heat = units[heatId];
  if (!heatIds.has(heatId) || heat?.status !== 'published') return true;
  const { qualified, tieAtCutoff } = qualifiers(def.item, heat.rows, heat.qualifyN ?? DEFAULT_QUALIFY_N);
  const cls = new Map(heat.rows.map((r) => [r.key, r.classCode]));
  return [...qualified, ...tieAtCutoff].some((k) => cls.get(k) === classCode);
}

/**
 * 頒獎梯次底下的本班領獎提醒。
 * 不是頒獎梯次、或這個梯次沒有本班年級的項目時回傳 null（畫面不顯示）。
 */
export function classAwardNotice(input: ClassAwardInput): ClassAwardNotice | null {
  const { event, classCode, entries, events, days, units, rules } = input;
  if (!(event.title || '').includes('頒獎')) return null;
  const grade = gradeOfClass(classCode);
  const gradeEntries = entries.filter((e) => e.grade === grade && !e.reserve);
  const defs = resultUnits(gradeEntries, events, {}).filter((d) => d.grade === grade);
  const heatIds = new Set(defs.filter((d) => d.round === 'heat').map((d) => d.id));
  const slotOf = awardSlotResolver({ events, days, awardSlots: input.awardSlots });
  const finals = defs.filter((d) => d.round === 'final' && slotOf(d).eventId === event.id);
  if (finals.length === 0) return null;

  const list: ClassAward[] = [];
  let unpublished = 0;
  for (const def of finals) {
    const unit = units[def.id];
    if (unit?.status !== 'published') {
      if (classInFinal(def, input, gradeEntries, heatIds)) unpublished++;
      continue;
    }
    const team = isTeamItem(def.item);
    for (const a of awards(def, unit, rules, awardPlacesOfUnit(def, unit, rules, input.awardPlaces))) {
      if (a.classCode !== classCode) continue;
      list.push({
        unitId: def.id,
        item: def.item,
        gender: def.gender,
        place: a.place,
        team,
        entry: team ? null : (entries.find((e) => e.id === a.rowKey) ?? null),
      });
    }
  }
  return { awards: list, unpublished };
}

/** 得獎的項目怎麼寫：「60M 男」「大隊接力」（大隊接力沒有性別） */
export const awardItemText = (a: Pick<ClassAward, 'item' | 'gender'>) => (a.gender === '全' ? a.item : `${a.item} ${a.gender}`);

// ---- 隱藏本班沒有晉級的決賽 ----

/**
 * 這些賽程裡，本班沒有人晉級的決賽（有預賽、預賽已公布、本班報名的每個項目＋性別都沒有人晉級）。
 * 一筆賽程有多個項目／性別時，全部都沒有人晉級才算；有一組還沒公布或有人晉級就照常顯示。
 */
export function hiddenFinalIds(list: ScheduleEvent[], base: Omit<FinalAdvanceInput, 'match'>): Set<string> {
  const out = new Set<string>();
  for (const ev of list) {
    const match = eventRosterMatch(ev, base.events);
    if (!match?.waitsForHeats) continue;
    if (finalAdvanceSummary(classFinalAdvance({ ...base, match })) === 'none') out.add(ev.id);
  }
  return out;
}

/** 依日期分組的賽程拿掉隱藏的賽程（整天都隱藏的那天也拿掉） */
export function withoutEvents(groups: GradeDay[], hidden: Set<string>): GradeDay[] {
  if (hidden.size === 0) return groups;
  return groups.map((g) => ({ ...g, events: g.events.filter((ev) => !hidden.has(ev.id)) })).filter((g) => g.events.length > 0);
}
