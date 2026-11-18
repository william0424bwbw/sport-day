// 競賽資料（管理者）：班級、積分規則；之後加上選手名單匯入、成績登錄。
// 不另開分頁：電腦版從頂部「競賽資料」按鈕、手機版從「設定」打開。
import { useState } from 'react';
import { Segmented } from '../../components/settings/Segmented';
import { ClassSettings } from './ClassSettings';
import { ScoringSettings } from './ScoringSettings';

const TABS = [
  { id: 'classes', label: '班級' },
  { id: 'scoring', label: '積分規則' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function CompetitionPanel() {
  const [tab, setTab] = useState<TabId>('classes');
  return (
    <div className="space-y-4" data-testid="competition-panel">
      <Segmented label="競賽資料" value={tab} options={TABS} onChange={setTab} />
      {tab === 'classes' && <ClassSettings />}
      {tab === 'scoring' && <ScoringSettings />}
      <p className="text-xs text-slate-400">接下來會加上：選手名單（報名表、抽籤分組表）匯入、成績登錄。</p>
    </div>
  );
}
