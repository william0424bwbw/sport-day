// 自訂匯出的「競賽表格」（管理者，全名）：各班參賽名單、檢錄名單、成績記錄表、頒獎名單。
// 打開時讀名單、抽籤、成績；選年級（檢錄名單另可選比賽日），再匯出 Excel（.csv）、列印／PDF 或存成圖片。
import { useMemo, useState, type ReactNode } from 'react';
import { GRADES } from '@shared/competition';
import {
  awardBatches,
  awardTable,
  checkInSheets,
  checkInTable,
  classRosters,
  classRosterTable,
  recordSheets,
  recordTable,
  type FlatTable,
} from '@shared/sheets';
import type { Day } from '@shared/types';
import { Segmented } from '../../components/settings/Segmented';
import { Chip } from '../../ui/Chip';
import { A4Preview } from '../A4Preview';
import { ExportOutput } from '../customExport/ExportOutput';
import { COMPETITION_TABLES, type CompetitionTableId } from './competitionTables';
import { useCompetitionLoading, useLoadCompetitionData, useSheetInput } from './sheetData';
import { PrintPages } from './SheetPrint';
import { AwardSheets, CheckInSheetPage, ClassRosterSheets, RecordSheetPage } from './SheetViews';

/** 比賽日按鈕上的短名稱，例如「12/14 (一) 立定跳遠」→「12/14」 */
const shortDay = (label: string) => label.split(/\s/)[0] || label;

export function CompetitionExport({ kind, dates }: { kind: CompetitionTableId; dates: Day[] }) {
  useLoadCompetitionData(true);
  const loading = useCompetitionLoading();
  const input = useSheetInput();
  const [grade, setGrade] = useState<number | null>(null);
  const [dayId, setDayId] = useState<string | null>(null);
  const [filled, setFilled] = useState<'blank' | 'filled'>('blank');
  const label = COMPETITION_TABLES.find((t) => t.id === kind)!.label;

  const grades = useMemo(
    () => GRADES.filter((g) => input.entries.some((e) => e.grade === g.n) || input.defs.some((d) => d.grade === g.n)),
    [input.entries, input.defs],
  );

  const out = useMemo((): { table: FlatTable; count: string; preview: ReactNode | ReactNode[]; sheet: ReactNode; empty: boolean; landscape?: boolean } => {
    switch (kind) {
      case 'classRoster': {
        const rosters = classRosters(input, grade);
        const node = <ClassRosterSheets rosters={rosters} />;
        return { table: classRosterTable(rosters), count: `${rosters.length} 班，共 ${rosters.reduce((n, c) => n + c.rows.length, 0)} 人次`, preview: node, sheet: node, empty: rosters.length === 0 };
      }
      case 'checkIn': {
        const sheets = checkInSheets(input, { grade, dayIds: dayId ? [dayId] : null });
        const pages = sheets.map((s) => <CheckInSheetPage key={s.eventId} sheet={s} />);
        return {
          table: checkInTable(sheets),
          count: `${sheets.length} 筆賽程（一筆一張 A4 橫式）`,
          preview: pages,
          sheet: <PrintPages pages={pages} />,
          empty: sheets.length === 0,
          landscape: true,
        };
      }
      case 'recordSheet': {
        const sheets = recordSheets(input, grade, filled === 'filled');
        const pages = sheets.map((s) => <RecordSheetPage key={s.unitId} sheet={s} />);
        return { table: recordTable(sheets), count: `${sheets.length} 張（一個項目一張 A4）`, preview: pages, sheet: <PrintPages pages={pages} />, empty: sheets.length === 0 };
      }
      case 'awards': {
        const batches = awardBatches(input, { grade });
        const node = <AwardSheets batches={batches} />;
        const units = batches.reduce((n, b) => n + b.units.length, 0);
        const published = batches.reduce((n, b) => n + b.units.filter((u) => u.published).length, 0);
        return { table: awardTable(batches), count: `${units} 個決賽項目，已公布 ${published} 個`, preview: node, sheet: node, empty: units === 0 };
      }
    }
  }, [kind, input, grade, dayId, filled]);

  const gradeLabel = grade === null ? '' : GRADES[grade - 1].label;
  const dayLabel = kind === 'checkIn' && dayId ? shortDay(dates.find((d) => d.id === dayId)?.label ?? '') : '';
  const fileBase = [label, gradeLabel, dayLabel].filter(Boolean).join('_').replace(/[\\/:*?"<>|\s]/g, '');

  return (
    <div className="space-y-4" data-testid="competition-export">
      <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
        <div>
          <h3 className="mb-1.5 text-sm font-semibold text-slate-700">年級</h3>
          <select
            aria-label="年級"
            value={grade ?? ''}
            onChange={(e) => setGrade(e.target.value ? Number(e.target.value) : null)}
            className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-40"
          >
            <option value="">全部年級</option>
            {grades.map((g) => (
              <option key={g.n} value={g.n}>
                {g.label}
              </option>
            ))}
          </select>
        </div>
        {kind === 'checkIn' && (
          <div className="min-w-0">
            <h3 className="mb-1.5 text-sm font-semibold text-slate-700">比賽日</h3>
            <div role="group" aria-label="比賽日" className="flex flex-wrap gap-1.5">
              <Chip active={dayId === null} onClick={() => setDayId(null)}>
                全部
              </Chip>
              {dates.map((d) => (
                <Chip key={d.id} active={dayId === d.id} onClick={() => setDayId(d.id)} title={d.label}>
                  {shortDay(d.label)}
                </Chip>
              ))}
            </div>
          </div>
        )}
        {kind === 'recordSheet' && (
          <Segmented
            label="內容"
            value={filled}
            options={[
              { id: 'blank', label: '空白（現場手寫）' },
              { id: 'filled', label: '填入已登錄的成績' },
            ]}
            onChange={setFilled}
          />
        )}
      </div>
      <p className="text-xs text-slate-500">這些表格有學生全名，只給大會工作人員使用，請不要公開張貼。</p>

      <ExportOutput
        countText={loading ? '讀取名單與成績中…' : out.count}
        table={out.table}
        fileBase={fileBase}
        emptyText={loading ? '讀取名單與成績中…' : out.empty ? emptyHint(kind) : null}
        preview={
          Array.isArray(out.preview) ? (
            <A4Preview pages={out.preview} landscape={out.landscape} testId="export-preview" />
          ) : (
            <A4Preview testId="export-preview">{out.preview}</A4Preview>
          )
        }
        sheet={out.sheet}
        landscape={out.landscape}
      />
    </div>
  );
}

function emptyHint(kind: CompetitionTableId): string {
  if (kind === 'checkIn') return '這個範圍沒有可以對到選手名單的賽程（賽程標題要寫項目，例如「六年級 60M 預賽」）。';
  if (kind === 'awards') return '還沒有決賽項目：先到「競賽資料 → 選手名單」匯入名單。';
  return '還沒有選手名單：先到「競賽資料 → 選手名單」匯入。';
}
