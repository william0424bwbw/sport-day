// 自訂匯出（成績記錄表、檢錄名單）上方的兩塊（2026-12-02 使用者要求：要印的時候不用再問人）：
//   「怎麼排」：一張放什麼、順序，照 shared/sheets.ts 的規則寫，改規則時這裡一起改。
//   「列印前檢查」：shared/printChecks.ts 找出會印出空白或少東西的地方，點「去改」跳到要改的頁面。
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { PrintCheckResult, PrintFix } from '@shared/printChecks';
import { TRACK_BLOCKS_PER_PAGE } from '@shared/sheets';
import { cn } from '../../ui/cn';

const RULES: Record<'checkIn' | 'recordSheet', [string, string][]> = {
  recordSheet: [
    ['徑賽（60M、100M、4×100接力）', `同年級、同項目、同性別一張；最多 ${TRACK_BLOCKS_PER_PAGE} 組，多的接下一張（橫式）`],
    ['對列接力、大隊接力', '一個年級一張，全部班級（橫式）'],
    ['田賽', '一個年級、一個項目、一個性別一張（直式；跳高橫式）'],
  ],
  checkIn: [
    ['一筆賽程', '一份；賽程勾了「檢錄名單要給誰」就勾幾個印幾份（右上角寫給誰），沒勾印一份。一份放不下會接下一張，每張都有抬頭'],
    ['原本樣式', '個人徑賽、4×100 接力、大隊接力可選依組道或依班級（依組道：一組一排、照道次，印號碼衣顏色）；對列接力、田賽一班一格'],
    ['成績記錄表樣式', '和成績記錄表同一個版面，標題改「檢錄單」'],
  ],
};

const ORDER = '比賽日 → 時間；同一筆賽程裡照標題寫的項目先後 → 年級 → 女 → 男 → 組別（沒有對到賽程的排最後）';

/** 怎麼排（一張放什麼） */
export function PrintRules({ kind }: { kind: 'checkIn' | 'recordSheet' }) {
  return (
    <details className="group rounded-xl border border-slate-200 bg-white" data-testid="print-rules">
      <summary className="flex min-h-10 cursor-pointer items-center gap-1.5 px-3 text-sm font-semibold text-slate-700">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
        怎麼排（一張放什麼）
        <span className="ml-1 text-xs font-normal text-slate-500">系統照固定的規則排，不用自己決定</span>
      </summary>
      <table className="w-full border-t border-slate-100 text-sm">
        <tbody className="divide-y divide-slate-100">
          {[...RULES[kind], ['順序', ORDER] as [string, string]].map(([k, v]) => (
            <tr key={k}>
              <th className="w-[38%] px-3 py-1.5 text-left align-top font-semibold text-slate-600">{k}</th>
              <td className="px-3 py-1.5 text-slate-800">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

const fixHref = (fix: Exclude<PrintFix, null>) =>
  fix.to === 'draw' ? `/admin/draw?grade=${fix.grade}` : `/admin/record?unit=${encodeURIComponent(fix.unitId)}`;
const fixLabel = (fix: Exclude<PrintFix, null>) => (fix.to === 'draw' ? '去抽籤分組' : '去成績登錄');

/** 列印前檢查：有問題的一項一行（紅、黃），沒問題的合成一行綠色 */
export function PrintChecks({ result }: { result: PrintCheckResult }) {
  const navigate = useNavigate();
  const { issues, ok } = result;
  if (issues.length === 0 && ok === 0) return null;
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="print-checks">
      <h3 className="border-b border-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700">
        列印前檢查
        <span className="ml-1.5 text-xs font-normal text-slate-500">{issues.length ? '照提醒改好再印，或現場手寫也可以' : ''}</span>
      </h3>
      <ul className="divide-y divide-slate-100">
        {issues.map((c) => (
          <li key={c.key} className="flex items-start gap-2 px-3 py-1.5 text-sm" data-testid="print-check" data-level={c.level}>
            {c.level === 'error' ? (
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="錯誤" />
            ) : (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" aria-label="提醒" />
            )}
            <span className="min-w-0 flex-1">
              <b className={cn(c.level === 'error' ? 'text-red-800' : 'text-slate-900')}>{c.title}</b>
              <span className="block text-xs text-slate-600">{c.detail}</span>
            </span>
            {c.fix && (
              <button
                type="button"
                onClick={() => void navigate(fixHref(c.fix!))}
                className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold whitespace-nowrap text-blue-700 hover:bg-blue-50"
                data-testid="print-check-fix"
              >
                {fixLabel(c.fix)} →
              </button>
            )}
          </li>
        ))}
        {ok > 0 && (
          <li className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-emerald-800" data-testid="print-check-ok">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden />
            {issues.length ? `其他 ${ok} 項都沒問題` : `勾選的 ${ok} 項都沒問題，可以印`}
          </li>
        )}
      </ul>
    </section>
  );
}
