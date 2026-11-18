// 成績登錄頁、管理者「成績」分頁共用：比賽項目清單、進度、預設名單、照片縮圖。
import { useMemo } from 'react';
import { classesOfGrade, GRADES } from '@shared/competition';
import { BIG_RELAY } from '@shared/draw';
import { defaultRows, finalRowsFromHeat, qualifiers, resultUnits, type UnitDef } from '@shared/results';
import { DEFAULT_QUALIFY_N, unitIdOf, type ResultRow, type ResultUnit } from '@shared/resultTypes';
import { RELAY_ITEM, type RosterEntry } from '@shared/roster';
import { useProject } from '../../stores/project';
import { useRoster } from '../../stores/roster';

/** 各年級的班級：班級設定 + 名單裡有的班 */
export function useClassesByGrade(): Record<number, string[]> {
  const settings = useProject((s) => s.settings);
  const entries = useRoster((s) => s.entries);
  return useMemo(() => {
    const out: Record<number, string[]> = {};
    for (const g of GRADES) {
      out[g.n] = [...new Set([...classesOfGrade(settings, g.n), ...entries.filter((e) => e.grade === g.n).map((e) => e.classCode)])].sort();
    }
    return out;
  }, [settings, entries]);
}

/** 所有比賽項目（依名單與賽程） */
export function useUnitDefs(): UnitDef[] {
  const entries = useRoster((s) => s.entries);
  const events = useProject((s) => s.events);
  const classesByGrade = useClassesByGrade();
  return useMemo(() => resultUnits(entries, events, classesByGrade), [entries, events, classesByGrade]);
}

/** 有填成績或狀態 */
export const rowFilled = (r: ResultRow) => Boolean(r.mark.trim() || r.status || r.place !== null);

export interface UnitProgress {
  state: 'none' | 'typing' | 'published';
  filled: number;
  total: number;
  photos: number;
}

export function unitProgress(unit: ResultUnit | undefined): UnitProgress {
  if (!unit) return { state: 'none', filled: 0, total: 0, photos: 0 };
  const filled = unit.rows.filter(rowFilled).length;
  const photos = unit.photos.length;
  const state = unit.status === 'published' ? 'published' : filled || photos ? 'typing' : 'none';
  return { state, filled, total: unit.rows.length, photos };
}

export const heatIdOf = (def: UnitDef) => unitIdOf(def.grade, def.item, def.gender, 'heat');

/** 決賽有沒有預賽 */
export const finalHasHeat = (def: UnitDef, defs: UnitDef[]) => def.round === 'final' && defs.some((d) => d.id === heatIdOf(def));

export interface BaseRows {
  rows: ResultRow[];
  qualifyN: number;
  /** 給紀錄組的提醒（決賽名單還不能產生等） */
  note: string | null;
}

/** 編輯畫面一開始的內容：存過的成績 → 決賽依預賽晉級者 → 名單 */
export function baseRowsOf(
  def: UnitDef,
  defs: UnitDef[],
  units: Record<string, ResultUnit>,
  entries: RosterEntry[],
  drawCodes: Record<string, string>,
  classes: string[],
): BaseRows {
  const saved = units[def.id];
  const qualifyN = saved?.qualifyN ?? DEFAULT_QUALIFY_N;
  if (saved && saved.rows.length) return { rows: saved.rows, qualifyN, note: null };
  if (finalHasHeat(def, defs)) {
    const heat = units[heatIdOf(def)];
    if (!heat || !heat.rows.some(rowFilled)) {
      return { rows: [], qualifyN, note: '預賽成績還沒輸入。預賽儲存後，決賽名單會依晉級的選手自動列出。' };
    }
    const q = qualifiers(def.item, heat.rows, heat.qualifyN ?? DEFAULT_QUALIFY_N);
    const rows = finalRowsFromHeat(def.item, heat);
    const note = q.tieAtCutoff.length
      ? `預賽最後一個晉級名額有 ${q.tieAtCutoff.length} 人同分，還沒列進決賽名單；請管理者在預賽指定名次後再回來。`
      : null;
    return { rows, qualifyN, note };
  }
  return { rows: defaultRows(def, entries, drawCodes, classes), qualifyN, note: null };
}

/** 一列的選手：個人項目顯示姓名；接力顯示隊員（小字）；大隊接力只有班級 */
export function useRowPeople(def: UnitDef): (row: ResultRow) => { name: string | null; members: string[] } {
  const entries = useRoster((s) => s.entries);
  return useMemo(() => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    const members = new Map<string, string[]>();
    if (def.item === RELAY_ITEM) {
      for (const e of [...entries].sort((a, b) => a.slot - b.slot)) {
        if (e.reserve || e.item !== RELAY_ITEM || e.gender !== def.gender || e.grade !== def.grade) continue;
        members.set(e.classCode, [...(members.get(e.classCode) ?? []), e.name]);
      }
    }
    return (row: ResultRow) => {
      if (def.item === BIG_RELAY) return { name: null, members: [] };
      if (def.item === RELAY_ITEM) return { name: null, members: members.get(row.classCode) ?? [] };
      return { name: byId.get(row.key)?.name ?? null, members: [] };
    };
  }, [entries, def.item, def.gender, def.grade]);
}

