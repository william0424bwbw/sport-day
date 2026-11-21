// 後台「表格列印・匯出」：各班參賽名單、檢錄名單、成績記錄表、頒獎名單（內容見 features/results/CompetitionExport.tsx），
// 以及當天操作卡（紀錄組、司令台、競賽組，見 features/dutyCards/DutyCards.tsx）。
// 選哪一種表格記在網址 ?table=，重新整理或分享網址時不會跑掉。
import { useSearchParams } from 'react-router';
import { useProject } from '../../stores/project';
import { Chip } from '../../ui/Chip';
import { DutyCards } from '../dutyCards/DutyCards';
import { CompetitionExport } from '../results/CompetitionExport';
import { COMPETITION_TABLES, isCompetitionTable } from '../results/competitionTables';

/** 當天操作卡不是競賽表格（不在自訂匯出裡），只在後台這裡 */
const DUTY_CARDS_TABLE = 'dutyCards';

export function CompetitionTables() {
  const dates = useProject((s) => s.dates);
  const [params, setParams] = useSearchParams();
  const param = params.get('table') ?? '';
  const kind = isCompetitionTable(param) || param === DUTY_CARDS_TABLE ? param : COMPETITION_TABLES[0].id;
  const tabs = [...COMPETITION_TABLES, { id: DUTY_CARDS_TABLE, label: '當天操作卡' }];

  return (
    <div className="space-y-4" data-testid="admin-tables">
      <div role="group" aria-label="表格種類" className="flex flex-wrap gap-1.5" data-testid="admin-table-kinds">
        {tabs.map((t) => (
          <Chip
            key={t.id}
            className="min-h-11"
            active={kind === t.id}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('table', t.id);
              setParams(next, { replace: true });
            }}
          >
            {t.label}
          </Chip>
        ))}
      </div>
      {kind === DUTY_CARDS_TABLE ? (
        <DutyCards />
      ) : (
        <CompetitionExport key={kind} kind={kind} dates={dates} />
      )}
    </div>
  );
}
