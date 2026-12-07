// 抽籤表列印：空白表帶去現場抽，或印出抽籤結果公告。每年級一張，每個項目＋性別一塊「班級｜分組道次」；
// 個人徑賽一班兩位，多一欄姓名（管理者用，印全名）。
// 填入抽籤結果時，大隊接力有填顏色的話多兩欄「棒子｜號碼衣」。
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { bigRelayOf, classesOfGrade, GRADES, type BigRelayGrade } from '@shared/competition';
import { BIG_RELAY, drawBlocks, drawRowName, type DrawBlock } from '@shared/draw';
import type { RosterEntry } from '@shared/roster';
import { useMeetName } from '../../hooks/useMeetName';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useRoster } from '../../stores/roster';
import { Segmented } from '../../components/settings/Segmented';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { A4Preview } from '../A4Preview';
import { chunk } from '../chunk';
import { RepeatHeader } from '../RepeatHeader';

interface Sheet {
  grade: number;
  blocks: DrawBlock[];
}

export function DrawPrint({ grade, codes, relay }: { grade: number; codes: Record<string, string>; relay: BigRelayGrade }) {
  const settings = useProject((s) => s.settings);
  const events = useProject((s) => s.events);
  const entries = useRoster((s) => s.entries);
  const savedCodes = useDraws((s) => s.codes);
  const [filled, setFilled] = useState<'blank' | 'filled'>('blank');
  const [scope, setScope] = useState<'grade' | 'all'>('grade');

  const sheets: Sheet[] = (scope === 'all' ? GRADES.map((g) => g.n) : [grade])
    .map((n) => {
      const classes = [...new Set([...classesOfGrade(settings, n), ...entries.filter((e) => e.grade === n).map((e) => e.classCode)])].sort();
      return { grade: n, blocks: drawBlocks(n, classes, entries, events) };
    })
    .filter((s) => s.blocks.length > 0);
  // 這個年級用畫面上的內容（可能還沒儲存），其他年級用雲端的
  const codesOf = (n: number) => (n === grade ? codes : savedCodes);
  const savedRelay = bigRelayOf(settings);
  const relayOf = (n: number): BigRelayGrade | null => (n === grade ? relay : (savedRelay[n] ?? null));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const content = (
    <DrawSheets
      sheets={sheets}
      byId={byId}
      codesOf={filled === 'filled' ? codesOf : null}
      relayOf={filled === 'filled' ? relayOf : null}
    />
  );

  return (
    <div className="space-y-3" data-testid="draw-print">
      <div className="grid gap-2 sm:grid-cols-2">
        <Segmented
          label="內容"
          value={filled}
          options={[
            { id: 'blank', label: '空白（現場抽籤用）' },
            { id: 'filled', label: '填入抽籤結果' },
          ]}
          onChange={setFilled}
        />
        <Segmented
          label="範圍"
          value={scope}
          options={[
            { id: 'grade', label: `只印${GRADES[grade - 1].label}` },
            { id: 'all', label: '全部年級' },
          ]}
          onChange={setScope}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
          列印／另存 PDF
        </Button>
        <span className="text-xs text-slate-500">一個年級一張 A4；印不下時接到下一張，每張都有標題。</span>
      </div>
      <A4Preview testId="draw-preview">{content}</A4Preview>
      {createPortal(
        <div id="print-root" className="hidden print:block">
          {content}
        </div>,
        document.body,
      )}
    </div>
  );
}

function DrawSheets({
  sheets,
  byId,
  codesOf,
  relayOf,
}: {
  sheets: Sheet[];
  byId: Map<string, RosterEntry>;
  codesOf: ((grade: number) => Record<string, string>) | null;
  relayOf: ((grade: number) => BigRelayGrade | null) | null;
}) {
  const meetName = useMeetName();
  return (
    <>
      {sheets.map((s, i) => (
        <div
          key={s.grade}
          className={i < sheets.length - 1 ? 'break-after-page' : undefined}
          data-testid="draw-sheet"
        >
          {/* 標題放在 thead：一個年級印成兩張時，第二張也有標題（12/7 使用者：每一頁都要有標題） */}
          <RepeatHeader
            header={
              <h2 className="mb-1 text-center text-[20px] font-bold text-black" data-testid="draw-sheet-title">
                {meetName && meetName + '　'}
                {GRADES[s.grade - 1].label} 徑賽抽籤分組表
              </h2>
            }
            rows={chunk(s.blocks, 3).map((row) => (
          <div className="grid grid-cols-3 items-start gap-x-3">
            {row.map((b) => {
              const relay = b.item === BIG_RELAY ? relayOf?.(s.grade) : null;
              const colors = relay && Object.keys(relay.colors).length > 0 ? relay.colors : null;
              // 個人徑賽一班兩位：多一欄姓名
              const person = b.item === '60M' || b.item === '100M';
              return (
                <table key={b.key} className="w-full border-collapse break-inside-avoid text-[13px] text-black" data-testid="draw-sheet-block">
                  <thead>
                    <tr>
                      <th colSpan={colors ? 4 : person ? 3 : 2} className="border border-black bg-slate-100 px-1 py-1 text-center font-bold">
                        {b.label}
                        {relay?.count && <span className="ml-1 text-[11px] font-semibold">（每班 {relay.count} 人）</span>}
                      </th>
                    </tr>
                    <tr>
                      <th className={cn('border border-black px-1 py-0.5 font-semibold', colors || person ? 'w-[24%]' : 'w-1/2')}>班級</th>
                      {person && <th className="border border-black px-1 py-0.5 font-semibold">姓名</th>}
                      <th className={cn('border border-black px-1 py-0.5 font-semibold', person && 'w-[28%]')}>
                        {colors || person ? '組道' : '分組道次'}
                      </th>
                      {colors && <th className="w-[24%] border border-black px-0.5 py-0.5 text-[11.5px] font-semibold">棒子</th>}
                      {colors && <th className="w-[24%] border border-black px-0.5 py-0.5 text-[11.5px] font-semibold">號碼衣</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r) => {
                      const c = r.classCode;
                      return (
                        <tr key={r.id} data-testid="draw-sheet-row">
                          <td className="h-[22px] border border-black px-1 text-center font-mono tabular-nums">{c}</td>
                          {person && (
                            <td className="border border-black px-1 text-center whitespace-nowrap" data-testid="draw-sheet-name">
                              {drawRowName(b, r, byId) ?? ''}
                            </td>
                          )}
                          <td className="border border-black px-1 text-center font-mono font-bold tabular-nums">
                            {codesOf?.(s.grade)[r.id] ?? ''}
                          </td>
                          {colors && <td className="border border-black px-0.5 text-center text-[12px] font-bold">{colors[c]?.baton ?? ''}</td>}
                          {colors && <td className="border border-black px-0.5 text-center text-[12px] font-bold">{colors[c]?.bib ?? ''}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            })}
          </div>
            ))}
          />
        </div>
      ))}
    </>
  );
}
