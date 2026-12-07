// P10：成績登錄時顯示這個項目的大會紀錄；有人破紀錄（或平紀錄）馬上標出來（還沒存也會算）。
import { Trophy } from 'lucide-react';
import { useMemo } from 'react';
import { markWithUnit, meetRecordKey, meetRecordLine, meetRecordsOf, RECORD_LABELS, recordResults } from '@shared/meetRecords';
import type { UnitDef } from '@shared/results';
import type { ResultRow } from '@shared/resultTypes';
import type { RowPeople } from '@shared/sheets';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';

export function MeetRecordBanner({ def, rows, people }: { def: UnitDef; rows: ResultRow[]; people: (row: ResultRow) => RowPeople }) {
  const settings = useProject((s) => s.settings);
  const record = meetRecordsOf(settings)[meetRecordKey(def)] ?? null;
  const hits = useMemo(() => recordResults(def.item, rows, record), [def.item, rows, record]);
  if (!record) return null;
  const list = rows.filter((r) => hits[r.key]);
  return (
    <div
      className={cn('rounded-xl border px-3 py-2 text-sm', list.length ? 'border-rose-300 bg-rose-50 text-rose-900' : 'border-slate-200 bg-white text-slate-700')}
      data-testid="meet-record-banner"
    >
      <p className="flex items-center gap-1.5 font-bold">
        <Trophy className={cn('size-4 shrink-0', list.length ? 'text-rose-600' : 'text-amber-500')} aria-hidden />
        {meetRecordLine(def.item, record)}
      </p>
      {list.length > 0 && (
        <ul className="mt-1 space-y-0.5" data-testid="meet-record-hits">
          {list.map((r) => {
            const p = people(r);
            return (
              <li key={r.key} className="font-semibold">
                {RECORD_LABELS[hits[r.key]]}：{r.classCode} {p.name ?? ''} {markWithUnit(def.item, r.mark)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
