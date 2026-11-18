// 競賽資料（管理者）：班級、選手名單、抽籤分組、積分規則；之後加上成績登錄。
// 不另開分頁：電腦版從頂部「競賽資料」按鈕、手機版從「設定」打開。
import { useState } from 'react';
import { Segmented } from '../../components/settings/Segmented';
import { ClassSettings } from './ClassSettings';
import { DrawEditor } from './DrawEditor';
import { RosterImport } from './RosterImport';
import { ScoringSettings } from './ScoringSettings';

const TABS = [
  { id: 'classes', label: '班級' },
  { id: 'roster', label: '選手名單' },
  { id: 'draw', label: '抽籤分組' },
  { id: 'scoring', label: '積分規則' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function CompetitionPanel() {
  const [tab, setTab] = useState<TabId>('classes');
  return (
    <div className="space-y-4" data-testid="competition-panel">
      <Segmented label="競賽資料" value={tab} options={TABS} onChange={setTab} />
      {tab === 'classes' && <ClassSettings />}
      {tab === 'roster' && <RosterImport />}
      {tab === 'draw' && <DrawEditor />}
      {tab === 'scoring' && <ScoringSettings />}
      <p className="text-xs text-slate-400">接下來會加上：成績登錄（紀錄組）。</p>
    </div>
  );
}
