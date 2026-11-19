// 成績登錄頁、管理者「成績」分頁共用：比賽項目清單、進度、預設名單、照片縮圖。
import { useMemo } from 'react';
import { classesOfGrade, GRADES } from '@shared/competition';
import { resultUnits, rowFilled, type UnitDef } from '@shared/results';
import type { ResultRow, ResultUnit } from '@shared/resultTypes';
import { peopleOf, type RowPeople } from '@shared/sheets';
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

export { baseRowsOf, finalHasHeat, heatIdOf, rowFilled, type BaseRows } from '@shared/results';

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

/** 一列的選手：個人項目顯示姓名；接力顯示隊員（小字）；大隊接力只有班級 */
export function useRowPeople(def: UnitDef): (row: ResultRow) => RowPeople {
  const entries = useRoster((s) => s.entries);
  return useMemo(() => peopleOf({ item: def.item, grade: def.grade, gender: def.gender }, entries), [entries, def.item, def.gender, def.grade]);
}
