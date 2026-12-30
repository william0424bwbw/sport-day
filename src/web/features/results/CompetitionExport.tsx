// 自訂匯出的「競賽表格」（管理者，全名）：各班參賽名單、檢錄名單、成績記錄表、頒獎名單。
// 打開時讀名單、抽籤、成績；各班參賽名單、頒獎名單選年級；檢錄名單、成績記錄表用挑選清單（PrintPicker）勾要印的項目，
// 再匯出 Excel（.csv）、列印／PDF 或存成圖片（只含勾選的項目，順序照原本的順序）。
import { useMemo, useState, type ReactNode } from 'react';
import { awardMergeBook } from '@shared/awardMerge';
import { GRADES } from '@shared/competition';
import {
  awardBatches,
  awardCardPages,
  awardCards,
  awardCardTable,
  awardTable,
  blockedNotice,
  checkInSheets,
  checkInTable,
  classRosters,
  classRosterTable,
  recordSheets,
  recordSheetsBySchedule,
  recordTable,
  type CheckInOrder,
  type FlatTable,
} from '@shared/sheets';
import { printChecks, type PrintCheckResult } from '@shared/printChecks';
import { staleFinalNotice } from '@shared/results';
import type { Day } from '@shared/types';
import { Segmented } from '../../components/settings/Segmented';
import { A4Preview } from '../A4Preview';
import { AwardMergeDownload, AwardMergePreview } from '../awardMerge/AwardMergePreview';
import { ExportOutput } from '../customExport/ExportOutput';
import { COMPETITION_TABLES, type CompetitionTableId } from './competitionTables';
import { rosterMasked, useCompetitionLoading, useLoadCompetitionData, useSheetInput } from './sheetData';
import { PrintChecks, PrintRules } from './PrintGuide';
import { PrintPicker } from './PrintPicker';
import { isPicked, useExcluded, type PickItem } from './printPick';
import { PrintPages } from './SheetPrint';
import { recordPageNodes } from './recordPageNodes';
import { AwardSheets, CheckInSheetPage, ClassRosterSheets } from './SheetViews';
import { AwardCardPage } from './AwardCards';

/** 比賽日按鈕上的短名稱，例如「12/14 (一) 立定跳遠」→「12/14」 */
const shortDay = (label: string) => label.split(/\s/)[0] || label;

export function CompetitionExport({ kind, dates }: { kind: CompetitionTableId; dates: Day[] }) {
  useLoadCompetitionData(true);
  const loading = useCompetitionLoading();
  const input = useSheetInput();
  // 名單是沒登入時讀的（伺服器已遮名）：提醒先登入
  const namesMasked = useMemo(() => rosterMasked(input.entries), [input.entries]);
  const [grade, setGrade] = useState<number | null>(null);
  const [filled, setFilled] = useState<'blank' | 'filled'>('blank');
  const [awardStyle, setAwardStyle] = useState<'plain' | 'check'>('plain');
  // 檢錄名單：依組道（一組一張小表）或依班級（一班一格）；Excel 也照這個排
  const [checkInOrder, setCheckInOrder] = useState<CheckInOrder>('heat');
  // 檢錄單樣式：原本的（依班級一班一格／依組道小表），或和成績記錄表一樣的版面（標題改「檢錄單」）
  const [checkInStyle, setCheckInStyle] = useState<'list' | 'record'>('list');
  // 檢錄名單實際印成幾張（預覽排好後回報）
  const [printed, setPrinted] = useState(0);
  const label = COMPETITION_TABLES.find((t) => t.id === kind)!.label;

  const picking = kind === 'checkIn' || kind === 'recordSheet';
  const [excluded, setExcluded] = useExcluded(kind);
  const dayText = (dateId: string, time: string) =>
    `${shortDay(dates.find((d) => d.id === dateId)?.label ?? '')} ${time}`.trim();

  const grades = useMemo(
    () => GRADES.filter((g) => input.entries.some((e) => e.grade === g.n) || input.defs.some((d) => d.grade === g.n)),
    [input.entries, input.defs],
  );

  const out = useMemo((): {
    table: FlatTable;
    count: string;
    /** 張數要等預覽排好才知道（檢錄名單一份可能印好幾張） */
    countOf?: (printed: number) => string;
    preview: ReactNode | ReactNode[];
    sheet: ReactNode;
    empty: boolean;
    landscape?: boolean | boolean[];
    /** 一項可以印好幾張（檢錄名單）：預覽只提示張數，不標「超過一頁」 */
    multiPage?: boolean;
    items?: PickItem[];
    notice?: string | null;
    /** 列印前檢查（成績記錄表、檢錄名單） */
    checks?: PrintCheckResult;
    /** 其他下載按鈕（獎狀套印 .xlsx） */
    extra?: ReactNode;
    /** 不提供 Excel（.csv） */
    noCsv?: boolean;
  } => {
    switch (kind) {
      case 'classRoster': {
        const rosters = classRosters(input, grade);
        const node = <ClassRosterSheets rosters={rosters} />;
        return { table: classRosterTable(rosters), count: `${rosters.length} 班，共 ${rosters.reduce((n, c) => n + c.rows.length, 0)} 人次`, preview: node, sheet: node, empty: rosters.length === 0 };
      }
      case 'checkIn': {
        const all = checkInSheets(input);
        const items: PickItem[] = all.map((s) => ({
          id: s.eventId,
          label: s.title,
          grades: s.grades,
          dayId: s.dateId || null,
          when: dayText(s.dateId, s.time),
          disabled: null,
        }));
        const sheets = all.filter((s) => !excluded.has(s.eventId));
        // 賽程勾了「檢錄名單要給誰」：一個對象印一份，右上角標示；沒勾印一份
        const copiesOf = (x: (typeof sheets)[number]) => (x.copies.length ? x.copies : [null]);
        const records = recordSheets(input, null, false);
        const pickedUnits = new Set(sheets.flatMap((x) => x.unitIds));
        const checks = printChecks(records.filter((r) => pickedUnits.has(r.unitId)), input);
        if (checkInStyle === 'record') {
          // 成績記錄表樣式：這筆賽程的記錄表，標題「記錄表」改「檢錄單」（還不能印的決賽跳過）
          const pages: ReactNode[] = [];
          const landscape: boolean[] = [];
          for (const x of sheets) {
            // 照這筆賽程的先後（例「100M + 60M 決賽」：先全部年級的 100M，再 60M）
            const units = x.unitIds.flatMap((id) => records.filter((r) => r.unitId === id));
            for (const copy of copiesOf(x)) {
              const r = recordPageNodes(units, { copy, retitle: (t) => t.replace(/記錄表/, '檢錄單') });
              pages.push(...r.pages);
              landscape.push(...r.landscape);
            }
          }
          return {
            table: checkInTable(sheets, checkInOrder),
            count: `${sheets.length} 筆賽程，共 ${pages.length} 張（成績記錄表樣式）`,
            preview: pages,
            sheet: <PrintPages pages={pages} />,
            empty: pages.length === 0,
            landscape,
            items,
            checks,
          };
        }
        const pages = sheets.flatMap((x) =>
          copiesOf(x).map((copy) => (
            <CheckInSheetPage key={`${x.eventId}-${copy ?? ''}`} sheet={x} order={checkInOrder} copy={copy} />
          )),
        );
        return {
          table: checkInTable(sheets, checkInOrder),
          count: '',
          countOf: (n) => `${sheets.length} 筆賽程${pages.length > sheets.length ? `、${pages.length} 份（依「檢錄名單要給誰」）` : ''}，共 ${Math.max(n, pages.length)} 張 A4 橫式`,
          preview: pages,
          sheet: <PrintPages pages={pages} />,
          empty: sheets.length === 0,
          landscape: true,
          multiPage: true,
          items,
          checks,
        };
      }
      case 'recordSheet': {
        const all = recordSheetsBySchedule(recordSheets(input, null, filled === 'filled'), input);
        const items: PickItem[] = all.map((s) => ({
          id: s.unitId,
          label: s.label,
          grades: [s.grade],
          dayId: s.event?.dateId || null,
          when: s.event ? dayText(s.event.dateId, s.event.time) : '沒有賽程',
          disabled: s.blocked?.reason ?? null,
        }));
        const sheets = all.filter((s) =>
          isPicked({ id: s.unitId, disabled: s.blocked?.reason ?? null }, excluded),
        );
        const { pages, landscape } = recordPageNodes(sheets);
        const wide = landscape.filter(Boolean).length;
        return {
          table: recordTable(sheets),
          count: `${pages.length} 張 A4（徑賽、跳高橫式 ${wide} 張、田賽直式 ${pages.length - wide} 張）`,
          preview: pages,
          sheet: <PrintPages pages={pages} />,
          empty: sheets.length === 0,
          landscape,
          items,
          checks: printChecks(sheets, input),
          // 預賽更正後決賽名單沒跟著更新（N4）的提醒放前面
          notice: [staleFinalNotice(input.defs, input.units), blockedNotice(all)].filter(Boolean).join(' ') || null,
        };
      }
      case 'awards': {
        const batches = awardBatches(input, { grade });
        const node = <AwardSheets batches={batches} checkColumns={awardStyle === 'check'} />;
        const units = batches.reduce((n, b) => n + b.units.length, 0);
        const published = batches.reduce((n, b) => n + b.units.filter((u) => u.published).length, 0);
        return { table: awardTable(batches), count: `${units} 個決賽項目，已公布 ${published} 個`, preview: node, sheet: node, empty: units === 0 };
      }
      case 'awardCards': {
        // 頒獎點名卡：已公布的決賽一項一張，一張 A4 切 4 張（依年級 → 賽程順序）
        const cards = awardCards(input, { grade });
        const pages = awardCardPages(cards).map((p, i) => <AwardCardPage key={i} cards={p} />);
        const all = awardBatches(input, { grade }).reduce((n, b) => n + b.units.filter((u) => !u.unitId.startsWith('champion-')).length, 0);
        return {
          table: awardCardTable(cards),
          count: `${cards.length} 張點名卡（已公布的決賽；共 ${all} 項），${pages.length} 張 A4，一張切 4 張`,
          preview: pages,
          sheet: <PrintPages pages={pages} />,
          empty: cards.length === 0,
          landscape: false,
        };
      }
      case 'awardMerge': {
        // 學校用 Word 合併列印印獎狀的 Excel：一個項目一個工作表（全部年級，不分年級）
        const sheets = awardMergeBook(input);
        const node = <AwardMergePreview sheets={sheets} />;
        const people = sheets.filter((s) => s.kind === 'list').reduce((n, s) => n + s.rows.length, 0);
        const breaks = sheets.find((s) => s.kind === 'records')?.rows.length ?? 0;
        return {
          table: { header: [], rows: [] },
          noCsv: true,
          count: `${sheets.length} 個工作表，得獎名單 ${people} 列${breaks ? `，破大會紀錄 ${breaks} 筆` : ''}`,
          preview: node,
          sheet: node,
          empty: !sheets.some((s) => s.kind === 'list'),
          extra: <AwardMergeDownload sheets={sheets} fileBase="獎狀套印" />,
        };
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayText 只依 dates
  }, [kind, input, grade, filled, awardStyle, checkInOrder, checkInStyle, excluded, dates]);

  const gradeLabel = grade === null || picking ? '' : GRADES[grade - 1].label;
  const fileBase = [label, gradeLabel]
    .filter(Boolean)
    .join('_')
    .replace(/[\\/:*?"<>|\s]/g, '');

  const output = (
    <ExportOutput
      countText={loading ? '讀取名單與成績中…' : (out.countOf?.(printed) ?? out.count)}
      table={out.noCsv ? null : out.table}
      fileBase={fileBase}
      extra={out.extra}
      emptyText={
        loading
          ? '讀取名單與成績中…'
          : out.empty
            ? picking && out.items?.length
              ? '沒有勾選要印的項目。'
              : emptyHint(kind)
            : null
      }
      preview={
        Array.isArray(out.preview) ? (
          <A4Preview pages={out.preview} landscape={out.landscape} multiPage={out.multiPage} onSheets={setPrinted} testId="export-preview" />
        ) : (
          <A4Preview testId="export-preview">{out.preview}</A4Preview>
        )
      }
      sheet={out.sheet}
      landscape={Array.isArray(out.landscape) ? out.landscape.some(Boolean) : out.landscape}
    />
  );
  return (
    <div className="space-y-4" data-testid="competition-export">
      <div className={picking ? 'space-y-3' : 'grid gap-4 sm:grid-cols-[auto_1fr]'}>
        {!picking && kind !== 'awardMerge' && (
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
        )}
        {kind === 'awards' && (
          <div className="max-w-xl" data-testid="award-style">
            <h3 className="mb-1.5 text-sm font-semibold text-slate-700">版本</h3>
            <Segmented
              label="版本"
              value={awardStyle}
              options={[
                { id: 'plain', label: '一般（頒獎用）' },
                { id: 'check', label: '獎狀核對（每列可打勾）' },
              ]}
              onChange={setAwardStyle}
            />
          </div>
        )}
        {kind === 'checkIn' && (
          <div className="max-w-xl" data-testid="checkin-style">
            <h3 className="mb-1.5 text-sm font-semibold text-slate-700">樣式</h3>
            <Segmented
              label="檢錄單樣式"
              value={checkInStyle}
              options={[
                { id: 'list', label: '原本樣式（依班級／依組道）' },
                { id: 'record', label: '成績記錄表樣式' },
              ]}
              onChange={setCheckInStyle}
            />
          </div>
        )}
        {kind === 'checkIn' && checkInStyle === 'list' && (
          <div className="max-w-xl" data-testid="checkin-order">
            <h3 className="mb-1.5 text-sm font-semibold text-slate-700">排列</h3>
            <Segmented
              label="檢錄名單排列"
              value={checkInOrder}
              options={[
                { id: 'heat', label: '依組道（第 1 組 1-1、1-2…）' },
                { id: 'class', label: '依班級（601、602…）' },
              ]}
              onChange={setCheckInOrder}
            />
            <p className="mt-1 text-xs text-slate-500">個人徑賽、接力、大隊接力才有差別（依組道：一組一排、照道次；印號碼衣顏色）；對列接力、田賽都是一班一格。</p>
          </div>
        )}
        {kind === 'recordSheet' && (
          <div className="max-w-xl" data-testid="record-fill-mode">
            <h3 className="mb-1.5 text-sm font-semibold text-slate-700">內容</h3>
            <Segmented
              label="內容"
              value={filled}
              options={[
                { id: 'blank', label: '空白（現場手寫）' },
                { id: 'filled', label: '填入已登錄的成績' },
              ]}
              onChange={setFilled}
            />
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">這些表格有學生全名，只給大會工作人員使用，請不要公開張貼。</p>
      {/* 規則：工作人員用的表格（參賽名單、檢錄、記錄表、頒獎）一律印全名；遮名只用在公開、投影、導師看的畫面 */}
      {namesMasked && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" data-testid="sheet-masked">
          現在的姓名是遮名版（王○明），因為這台裝置還沒用管理者或工作組別密碼登入。登入後會自動換成全名再印。
        </p>
      )}

      {picking && out.items ? (
        <div className="space-y-3">
          <PrintRules kind={kind === 'checkIn' ? 'checkIn' : 'recordSheet'} />
          <PrintPicker items={out.items} excluded={excluded} onChange={setExcluded} days={dates} />
          {!loading && out.checks && <PrintChecks result={out.checks} />}
          {out.notice && (
            <p
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
              data-testid="sheet-notice"
            >
              {out.notice}
            </p>
          )}
          <div className="min-w-0">{output}</div>
        </div>
      ) : (
        output
      )}
    </div>
  );
}

function emptyHint(kind: CompetitionTableId): string {
  if (kind === 'checkIn') return '這個範圍沒有可以對到選手名單的賽程（賽程標題要寫項目，例如「六年級 60M 預賽」）。';
  if (kind === 'awardCards') return '還沒有公布成績的決賽：成績公布後才有點名卡。';
  if (kind === 'awards' || kind === 'awardMerge') return '還沒有決賽項目：先到後台「選手名單」匯入名單。';
  return '還沒有選手名單：先到後台「選手名單」匯入。';
}
