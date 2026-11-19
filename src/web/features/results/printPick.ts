// 後台「表格列印・匯出」挑選要印的項目（畫面見 PrintPicker.tsx）：項目型別、記在這台裝置的「沒勾的項目」。
import { useState } from 'react';
import { KEYS, readString, writeString } from '../../services/storage';

export interface PickItem {
  id: string;
  label: string;
  /** 包含哪些年級（檢錄名單一筆賽程可能有多個年級） */
  grades: number[];
  /** 比賽日（沒排賽程 null） */
  dayId: string | null;
  /** 12/14 08:00–08:30；沒排賽程「沒有賽程」 */
  when: string;
  /** 還不能印的原因；可以印 = null */
  disabled: string | null;
}

function readExcluded(kind: string): Set<string> {
  try {
    const v: unknown = JSON.parse(readString(KEYS.printExcluded(kind)) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** 沒勾的項目（記在這台裝置） */
export function useExcluded(kind: string): [Set<string>, (next: Set<string>) => void] {
  const [excluded, setExcluded] = useState(() => readExcluded(kind));
  const update = (next: Set<string>) => {
    setExcluded(next);
    writeString(KEYS.printExcluded(kind), next.size ? JSON.stringify([...next]) : null);
  };
  return [excluded, update];
}

/** 會印的項目：有勾、而且可以印 */
export const isPicked = (item: Pick<PickItem, 'id' | 'disabled'>, excluded: Set<string>) =>
  !item.disabled && !excluded.has(item.id);
