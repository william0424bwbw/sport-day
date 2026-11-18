// 競賽資料（管理者）：班級、選手名單、抽籤分組、積分規則、成績（紀錄組密碼、公布）。
// 不另開分頁：電腦版從頂部「競賽資料」按鈕、手機版從「設定」打開。
import { useState } from 'react';
import { Segmented } from '../../components/settings/Segmented';
import { ClassSettings } from './ClassSettings';
import { DrawEditor } from './DrawEditor';
import { ResultsAdmin } from './ResultsAdmin';
import { RosterImport } from './RosterImport';
import { ScoringSettings } from './ScoringSettings';

const TABS = [
  { id: 'classes', label: '班級' },
  { id: 'roster', label: '選手名單' },
  { id: 'draw', label: '抽籤分組' },
  { id: 'scoring', label: '積分規則' },
  { id: 'results', label: '成績' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function CompetitionPanel() {
  const [tab, setTab] = useState<TabId>('classes');
  return (
    <div className="space-y-4" data-testid="competition-panel">
      {/* 手機上五個分頁擠一列：字縮小、不換行 */}
      <div className="max-sm:[&_button]:px-1 max-sm:[&_button]:text-[13px] max-sm:[&_button]:whitespace-nowrap">
        <Segmented label="競賽資料" value={tab} options={TABS} onChange={setTab} />
      </div>
      {tab === 'classes' && <ClassSettings />}
      {tab === 'roster' && <RosterImport />}
      {tab === 'draw' && <DrawEditor />}
      {tab === 'scoring' && <ScoringSettings />}
      {tab === 'results' && <ResultsAdmin />}
    </div>
  );
}
