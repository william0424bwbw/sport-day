// 賽程細節裡的「組別道次」：直接列抽籤結果，不用再拍照上傳道次表（使用者 11/29）。
// 資料和檢錄名單同一份（shared/sheets.ts 的 checkInSheets）；導師只讀得到已公布的年級（伺服器過濾），沒有組道就不顯示。
// 決賽每一列後面附預賽成績（12/19 使用者：要看有沒有破大會紀錄）。
import { ListOrdered } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { RECORD_LABELS, type RecordResult } from '@shared/meetRecords';
import { checkInSheets, type CheckInGroup } from '@shared/sheets';
import { useDraws } from '../../stores/draws';
import { staffAuth, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSheetInput } from '../results/sheetData';

interface Line {
  key: string;
  code: string;
  classCode: string;
  text: string;
  /** 決賽：預賽成績（加單位） */
  heatMark?: string;
  heatRecord?: RecordResult;
}

/** 一組的每一列；接力一隊合成一行（隊員用頓號連起來） */
function linesOf(group: CheckInGroup): Line[] {
  const out: Line[] = [];
  for (const r of group.rows) {
    if (r.span === 0 && out.length) {
      if (r.name) out[out.length - 1].text += (out[out.length - 1].text ? '、' : '') + r.name;
      continue;
    }
    const colors = r.colors ? [r.colors.baton && `${r.colors.baton}棒`, r.colors.bib && `${r.colors.bib}衣`].filter(Boolean).join('・') : '';
    out.push({ key: r.key, code: r.code, classCode: r.classCode, text: colors || r.name || '', heatMark: r.heatMark, heatRecord: r.heatRecord });
  }
  return out;
}

export function EventDrawList({ eventId, dateId }: { eventId: string; dateId: string }) {
  const input = useSheetInput();
  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load(staffAuth());
    if (!useDraws.getState().loaded) void useDraws.getState().load();
    // 決賽的組道要有成績資料（已公布的預賽、公開的決賽道次）；「全部項目」沒選班級時賽程頁不會讀
    if (!useResults.getState().loaded) void useResults.getState().load(staffAuth());
  }, []);

  const groups = useMemo(() => {
    const sheet = checkInSheets(input, { dayIds: [dateId] }).find((s) => s.eventId === eventId);
    return (sheet?.groups ?? []).filter((g) => g.rows.some((r) => r.code));
  }, [input, eventId, dateId]);
  if (!groups.length) return null;

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="event-draw-list">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-700">
        <ListOrdered className="size-4 text-violet-600" aria-hidden />
        組別道次（抽籤結果）
      </h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={`${g.unit}-${g.heat ?? g.label}`} className="rounded-lg bg-slate-50 p-2" data-testid="event-draw-group">
            <p className="text-sm font-bold text-slate-900">{g.label}</p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {linesOf(g).map((l) => (
                <li key={l.key} className="flex gap-2 tabular-nums" data-testid="event-draw-row">
                  <span className="w-10 shrink-0 font-mono font-bold text-violet-700">{l.code || '—'}</span>
                  <span className="w-10 shrink-0 font-semibold text-slate-700">{l.classCode}</span>
                  <span className="min-w-0 break-words text-slate-600">{l.text}</span>
                  {l.heatMark && <span className="ml-auto shrink-0 whitespace-nowrap text-slate-500" data-testid="event-draw-heat-mark">預賽 {l.heatMark}</span>}
                  {l.heatRecord && (
                    <span className={`shrink-0 whitespace-nowrap rounded px-1.5 text-xs font-bold text-white ${l.heatRecord === 'break' ? 'bg-red-600' : 'bg-amber-500'}`} data-testid="event-draw-heat-record">
                      {RECORD_LABELS[l.heatRecord]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {groups.some((g) => g.codeLabel === '組-道') && <p className="text-xs text-slate-500">組-道：例如 1-3 = 第 1 組第 3 道。</p>}
    </section>
  );
}
