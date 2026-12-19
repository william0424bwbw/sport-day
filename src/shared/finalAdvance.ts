// 導師的年級賽程：決賽項目下面列「本班晉級決賽」的選手和決賽道次（純函式，前端與 Worker 共用）。
// 只用已公布的資料：
//   - 晉級者：預賽單位已公布 → 依預賽成績計算（和決賽名單產生方式相同）；決賽單位已公布 → 用決賽名單。
//   - 決賽道次：管理者在決賽單位（草稿）抽籤／排的組道。Worker 只在預賽已公布、而且管理者按了「公布決賽道次」時，
//     把草稿決賽的「key、組、道」公開給所有人（publicFinalLanes；不含成績、狀態、名次）。
// 田賽沒有預賽（只有決賽）：直接列名單，用依班級順序的編號當試跳／試擲順序。
import { gradeOfClass } from './competition';
import { drawIdOfEntry, fieldOrderNo, parseDrawCode } from './draw';
import type { EventRosterMatch } from './eventRoster';
import { compareRows, itemKind, isTeamItem, qualifiers, resultUnits } from './results';
import type { Gender, RosterEntry } from './roster';
import { DEFAULT_QUALIFY_N, parseUnitId, unitIdOf, type ResultUnit } from './resultTypes';
import type { ScheduleEvent } from './types';

/** 公開的決賽道次（一列） */
export interface FinalLane {
  key: string;
  heat: number | null;
  lane: number | null;
}

/**
 * 公開給所有人的決賽道次：決賽單位還是草稿、同年級同項目同性別的預賽單位已公布、
 * 而且管理者按了「公布決賽道次」（lanesPublishedAt）時，
 * 只取有排道次的列的 key、組、道（成績、狀態、名次、照片都不給）。
 * 道次還沒公布（抽籤中、管理者還在確認）的決賽不放這裡：導師只看到晉級名單（由已公布的預賽算出），道次待抽籤。
 * 決賽單位已公布的不放這裡（一般人本來就讀得到整個單位，道次一起公開）。
 */
export function publicFinalLanes(units: Pick<ResultUnit, 'id' | 'status' | 'rows' | 'lanesPublishedAt'>[]): Record<string, FinalLane[]> {
  const status = new Map(units.map((u) => [u.id, u.status]));
  const out: Record<string, FinalLane[]> = {};
  for (const u of units) {
    const p = parseUnitId(u.id);
    if (!p || p.round !== 'final' || u.status === 'published' || !u.lanesPublishedAt) continue;
    if (status.get(unitIdOf(p.grade, p.item, p.gender, 'heat')) !== 'published') continue;
    const lanes = u.rows
      .filter((r) => typeof r.key === 'string' && Number.isInteger(r.lane) && (r.lane as number) > 0)
      .map((r) => ({ key: r.key, heat: Number.isInteger(r.heat) && (r.heat as number) > 0 ? r.heat : null, lane: r.lane }));
    if (lanes.length) out[u.id] = lanes;
  }
  return out;
}

/** 本班一位晉級者（接力是一隊） */
export interface FinalAdvancer {
  /** 個人：名單 id；接力：班級-項目-性別 */
  key: string;
  /** 個人項目對到的名單（姓名已依遮名設定處理；名單改過找不到時 null） */
  entry: RosterEntry | null;
  /** 接力（整隊） */
  team: boolean;
  /** 「第1組第3道」「第3道」「編號 7」；還沒排 = null（畫面寫「道次待排」） */
  laneText: string | null;
  /** 預賽最後一個晉級名額同分、還沒決定 */
  tie: boolean;
}

export type FinalAdvanceState =
  /** 預賽成績還沒公布 */
  | 'pending'
  /** 本班沒有選手晉級 */
  | 'none'
  /** 有晉級者（或沒有預賽、直接進決賽的名單） */
  | 'list';

export interface FinalAdvanceGroup {
  /** 決賽單位 id，例 6-60M-男-final */
  unitId: string;
  item: string;
  gender: Gender;
  /** 有預賽（false = 直接進決賽，例如田賽：列報名名單） */
  hasHeat: boolean;
  state: FinalAdvanceState;
  people: FinalAdvancer[];
}

export interface FinalAdvanceInput {
  match: EventRosterMatch;
  classCode: string;
  /** 選手名單（伺服器已依遮名設定處理過姓名） */
  entries: RosterEntry[];
  events: ScheduleEvent[];
  /** 成績單位（只會用已公布的；草稿一律不看） */
  units: Record<string, ResultUnit>;
  /** 公開的決賽道次（publicFinalLanes） */
  finalLanes: Record<string, FinalLane[]>;
  /** 抽籤結果（沒有預賽的徑賽決賽用抽到的組道） */
  drawCodes: Record<string, string>;
}

const laneTextOf = (heat: number | null, lane: number | null): string | null =>
  lane === null || !(lane > 0) ? null : heat !== null && heat > 0 ? `第${heat}組第${lane}道` : `第${lane}道`;

const teamKey = (classCode: string, item: string, gender: Gender) => `${classCode}-${item}-${gender}`;

/**
 * 一筆決賽賽程、這一班的晉級情形，依項目、性別分組。
 * 本班沒有報名的項目＋性別不列（全部都沒報 = 空陣列，畫面沿用「沒有報這一項」）。
 */
export function classFinalAdvance(input: FinalAdvanceInput): FinalAdvanceGroup[] {
  const { match, classCode, entries, events, units, finalLanes, drawCodes } = input;
  const grade = gradeOfClass(classCode);
  if (match.grades !== null && !match.grades.includes(grade)) return [];
  const gradeEntries = entries.filter((e) => e.grade === grade && !e.reserve);
  // 哪些年級＋項目＋性別有預賽單位（和成績登錄同一個判斷）
  const defIds = new Set(resultUnits(gradeEntries, events, {}).map((d) => d.id));
  const genders: Gender[] = match.gender ? [match.gender] : ['男', '女'];
  const groups: FinalAdvanceGroup[] = [];

  for (const item of match.items) {
    for (const gender of genders) {
      const own = gradeEntries
        .filter((e) => e.item === item && e.gender === gender && e.classCode === classCode)
        .sort((a, b) => a.slot - b.slot);
      if (own.length === 0) continue;
      const team = isTeamItem(item);
      const finalId = unitIdOf(grade, item, gender, 'final');
      const heatId = unitIdOf(grade, item, gender, 'heat');
      const byId = new Map(own.map((e) => [e.id, e]));
      const person = (key: string, laneText: string | null, tie = false): FinalAdvancer => ({
        key,
        entry: team ? null : (byId.get(key) ?? entries.find((e) => e.id === key) ?? null),
        team,
        laneText,
        tie,
      });

      // 沒有預賽：報名的人直接進決賽（田賽列編號＝試跳／試擲順序；徑賽列抽到的組道）
      if (!defIds.has(heatId)) {
        const people = team
          ? [person(teamKey(classCode, item, gender), drawLaneText(own[0], drawCodes))]
          : own.map((e) => {
              const no = itemKind(item) === 'field' ? fieldOrderNo(e) : null;
              return person(e.id, no !== null ? `編號 ${no}` : drawLaneText(e, drawCodes));
            });
        groups.push({ unitId: finalId, item, gender, hasHeat: false, state: 'list', people });
        continue;
      }

      const final = units[finalId];
      const heat = units[heatId];
      let people: FinalAdvancer[];
      if (final?.status === 'published') {
        // 決賽已公布：用決賽名單（含管理者排的組道）
        people = [...final.rows]
          .filter((r) => r.classCode === classCode)
          .sort(compareRows)
          .map((r) => person(r.key, laneTextOf(r.heat, r.lane)));
      } else if (heat?.status === 'published') {
        const { qualified, tieAtCutoff } = qualifiers(item, heat.rows, heat.qualifyN ?? DEFAULT_QUALIFY_N);
        const cls = new Map(heat.rows.map((r) => [r.key, r.classCode]));
        const lanes = new Map((finalLanes[finalId] ?? []).map((l) => [l.key, l]));
        const pick = (keys: string[], tie: boolean) =>
          keys
            .filter((k) => cls.get(k) === classCode)
            .map((k) => {
              const l = lanes.get(k);
              return person(k, tie || !l ? null : laneTextOf(l.heat, l.lane), tie);
            });
        people = [...pick(qualified, false), ...pick(tieAtCutoff, true)].sort(
          (a, b) => (a.entry?.slot ?? 0) - (b.entry?.slot ?? 0) || a.key.localeCompare(b.key),
        );
      } else {
        groups.push({ unitId: finalId, item, gender, hasHeat: true, state: 'pending', people: [] });
        continue;
      }
      groups.push({ unitId: finalId, item, gender, hasHeat: true, state: people.length ? 'list' : 'none', people });
    }
  }
  return groups;
}

/** 抽到的組道（接力是名額 1 那一格） */
function drawLaneText(e: RosterEntry, drawCodes: Record<string, string>): string | null {
  const id = drawIdOfEntry(e);
  const c = id ? parseDrawCode(drawCodes[id] ?? '') : null;
  return c && c !== 'invalid' ? laneTextOf(c.heat, c.lane) : null;
}

/** 整筆賽程的摘要：全部都還沒公布、全部都沒有人晉級時，畫面只寫一行 */
export function finalAdvanceSummary(groups: FinalAdvanceGroup[]): 'pending' | 'none' | 'mixed' | 'empty' {
  if (groups.length === 0) return 'empty';
  if (groups.every((g) => g.state === 'pending')) return 'pending';
  if (groups.every((g) => g.state === 'none')) return 'none';
  return 'mixed';
}

/**
 * 看不到草稿的人（導師、沒登入、司令台等沒有成績權限的組別）：把公開的決賽道次補成一個只有組道的決賽單位，
 * 讓司令台道次介紹、賽程細節的「組別道次」也照得到決賽道次（12/19 使用者：各班看得到、這兩處沒有）。
 * 已經有這個單位（管理者、記錄組讀得到草稿；或決賽已公布）就不動。補的單位是草稿、沒有成績。
 */
export function withPublicFinalLanes(units: Record<string, ResultUnit>, finalLanes: Record<string, FinalLane[]>): Record<string, ResultUnit> {
  const ids = Object.keys(finalLanes).filter((id) => !units[id] && finalLanes[id].length);
  if (!ids.length) return units;
  const out = { ...units };
  for (const id of ids) {
    const p = parseUnitId(id);
    if (!p) continue;
    const heatRows = new Map((units[unitIdOf(p.grade, p.item, p.gender, 'heat')]?.rows ?? []).map((r) => [r.key, r]));
    out[id] = {
      id,
      status: 'draft',
      ruleId: null,
      qualifyN: null,
      rows: finalLanes[id].map((l) => ({
        key: l.key,
        classCode: heatRows.get(l.key)?.classCode ?? l.key.split('-')[0],
        heat: l.heat,
        lane: l.lane,
        mark: '',
        status: '',
        place: null,
      })),
      photos: [],
      updatedAt: 0,
      updatedBy: 'admin',
      publishedAt: null,
      lanesPublishedAt: 1,
    };
  }
  return out;
}
