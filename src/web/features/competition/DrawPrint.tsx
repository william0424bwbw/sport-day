// 抽籤表列印：空白表帶去現場抽，或印出抽籤結果公告。每年級一張，每個項目＋性別一塊「班級｜分組道次」。
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { classesOfGrade, GRADES } from '@shared/competition';
import { drawBlocks, drawId, type DrawBlock } from '@shared/draw';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useRoster } from '../../stores/roster';
import { Segmented } from '../../components/settings/Segmented';
import { Button } from '../../ui/Button';
import { A4Preview } from '../A4Preview';

interface Sheet {
  grade: number;
  blocks: DrawBlock[];
}

export function DrawPrint({ grade, codes }: { grade: number; codes: Record<string, string> }) {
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
  const content = (
    <DrawSheets sheets={sheets} codesOf={filled === 'filled' ? codesOf : null} />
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
        <span className="text-xs text-slate-500">一個年級一張 A4。</span>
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

function DrawSheets({ sheets, codesOf }: { sheets: Sheet[]; codesOf: ((grade: number) => Record<string, string>) | null }) {
  return (
    <>
      {sheets.map((s, i) => (
        <div key={s.grade} className={i < sheets.length - 1 ? 'break-after-page' : undefined} data-testid="draw-sheet">
          <h2 className="mb-3 text-center text-[20px] font-bold text-black">{GRADES[s.grade - 1].label} 徑賽抽籤分組表</h2>
          <div className="grid grid-cols-3 items-start gap-x-3 gap-y-3">
            {s.blocks.map((b) => (
              <table key={b.key} className="w-full border-collapse break-inside-avoid text-[13px] text-black">
                <thead>
                  <tr>
                    <th colSpan={2} className="border border-black bg-slate-100 px-1 py-1 text-center font-bold">
                      {b.label}
                    </th>
                  </tr>
                  <tr>
                    <th className="w-1/2 border border-black px-1 py-0.5 font-semibold">班級</th>
                    <th className="border border-black px-1 py-0.5 font-semibold">分組道次</th>
                  </tr>
                </thead>
                <tbody>
                  {b.classes.map((c) => (
                    <tr key={c}>
                      <td className="h-[22px] border border-black px-1 text-center font-mono tabular-nums">{c}</td>
                      <td className="border border-black px-1 text-center font-mono font-bold tabular-nums">
                        {codesOf?.(s.grade)[drawId(c, b.item, b.gender, b.slot)] ?? ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
