// P10 大會紀錄：一個項目（年級×項目×性別）一筆，自己輸入成績和紀錄保持人；離開欄位就存。
// 在後台「系統」和「成績公布・頒獎」都有；管理者和負責成績公布的組別都能改（2026-11-24 使用者決定）。
// 項目清單跟著名單（有報名的項目才列）。
import { useEffect, useMemo, useState } from 'react';
import { GRADES } from '@shared/competition';
import {
  MEET_RECORD_HOLDER_MAX,
  MEET_RECORD_MARK_MAX,
  meetRecordKey,
  meetRecordLine,
  meetRecordMarkError,
  meetRecordsOf,
  CLOSE_RACE,
  DEFAULT_RECORD_NEAR,
  recordNearOf,
  recordNearSchema,
  type MeetRecords,
} from '@shared/meetRecords';
import { itemKind } from '@shared/results';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';
import { staffAuth } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { useUnitDefs } from '../results/resultData';

interface RecordItem {
  key: string;
  grade: number;
  item: string;
  label: string;
}

const inputCls = 'min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-base sm:text-sm';

export function MeetRecordSettings() {
  // 項目清單跟著名單：設定頁本來沒有讀名單
  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load(staffAuth());
  }, []);
  const defs = useUnitDefs();
  const settings = useProject((s) => s.settings);
  const records = meetRecordsOf(settings);
  const items = useMemo(() => {
    const seen = new Map<string, RecordItem>();
    for (const d of defs) {
      const key = meetRecordKey(d);
      if (!seen.has(key)) seen.set(key, { key, grade: d.grade, item: d.item, label: d.label.replace(/\s*(預賽|決賽)$/, '') });
    }
    return [...seen.values()];
  }, [defs]);
  const grades = GRADES.filter((g) => items.some((x) => x.grade === g.n));
  const [picked, setPicked] = useState<number | null>(null);
  const grade = picked ?? grades[0]?.n ?? 6;
  const list = items.filter((x) => x.grade === grade);
  const count = (g: number) => items.filter((x) => x.grade === g && records[x.key]).length;

  const save = (next: MeetRecords) => void saveSettings({ meetRecords: Object.keys(next).length ? next : undefined });

  const change = (x: RecordItem, patch: { mark?: string; holder?: string }) => {
    const cur = records[x.key] ?? { mark: '' };
    const mark = (patch.mark ?? cur.mark).trim();
    const holder = (patch.holder ?? cur.holder ?? '').trim();
    const error = meetRecordMarkError(x.item, mark);
    if (error) return toast(`${x.label}：${error}`, 'error');
    const next = { ...records };
    if (!mark) delete next[x.key];
    else next[x.key] = { mark, ...(holder ? { holder } : {}) };
    if (JSON.stringify(next[x.key]) !== JSON.stringify(records[x.key])) save(next);
  };

  return (
    <div className="space-y-3" data-testid="meet-record-settings">
      <p className="text-sm text-slate-600">
        每個項目一筆。登錄成績時比紀錄好就標「破大會紀錄」、一樣標「平大會紀錄」，成績公告、頒獎名單也會標出來；成績記錄表最下面印「大會紀錄：○○」。沒有紀錄的項目空白就好。
      </p>
      <RecordNearSettings />
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">還沒有比賽項目：先到「選手名單」匯入名單。</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="選擇年級">
            {grades.map((g) => (
              <button
                key={g.n}
                type="button"
                onClick={() => setPicked(g.n)}
                aria-pressed={grade === g.n}
                className={cn(
                  'min-h-10 rounded-xl border px-3 text-sm font-bold',
                  grade === g.n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {g.label}
                <span className="ml-1 text-xs font-semibold opacity-80">{count(g.n)}</span>
              </button>
            ))}
          </div>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {list.map((x) => {
              const r = records[x.key];
              return (
                <li key={`${x.key}-${r?.mark ?? ''}-${r?.holder ?? ''}`} className="grid gap-2 px-3 py-2 sm:grid-cols-[9rem_10rem_1fr] sm:items-center" data-testid="meet-record-row" data-key={x.key}>
                  <span className="font-semibold text-slate-800">{x.label}</span>
                  {/* 輸入框旁寫單位（12/7 使用者：大會紀錄每個地方都要有單位） */}
                  <span className="flex items-center gap-1.5">
                    <input
                      defaultValue={r?.mark ?? ''}
                      maxLength={MEET_RECORD_MARK_MAX}
                      placeholder={itemKind(x.item) === 'track' ? '例 9.8' : '例 3.25'}
                      aria-label={`${x.label} 大會紀錄成績`}
                      onBlur={(e) => change(x, { mark: e.target.value })}
                      className={cn(inputCls, 'min-w-0 flex-1 font-mono')}
                      data-testid="meet-record-mark"
                    />
                    <span className="shrink-0 text-sm font-semibold text-slate-600" data-testid="meet-record-unit">
                      {itemKind(x.item) === 'track' ? '秒' : '公尺'}
                    </span>
                  </span>
                  <input
                    defaultValue={r?.holder ?? ''}
                    maxLength={MEET_RECORD_HOLDER_MAX}
                    placeholder="紀錄保持人（可以不填，例 601 王小明 112 學年度）"
                    aria-label={`${x.label} 紀錄保持人`}
                    onBlur={(e) => change(x, { holder: e.target.value })}
                    className={inputCls}
                    data-testid="meet-record-holder"
                  />
                  {r && <span className="text-xs text-slate-500 sm:col-start-2 sm:col-end-4" data-testid="meet-record-preview">記錄表印：{meetRecordLine(x.item, r)}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** 接近紀錄的標準：逼近（差幾 % 以內）、接近（差幾 % 以內）；激戰的標準固定 */
function RecordNearSettings() {
  const settings = useProject((s) => s.settings);
  const cur = recordNearOf(settings);
  const save = (patch: Partial<typeof cur>) => {
    const next = { ...cur, ...patch };
    const ok = recordNearSchema.safeParse(next);
    if (!ok.success) return toast(ok.error.issues[0]?.message ?? '數字不對（0.1～30）', 'error');
    const same = next.tight === DEFAULT_RECORD_NEAR.tight && next.near === DEFAULT_RECORD_NEAR.near;
    void saveSettings({ recordNear: same ? undefined : next });
  };
  const field = (key: 'tight' | 'near', label: string) => (
    <label className="flex items-center gap-1.5 text-sm">
      <span className="font-semibold text-slate-700">{label}：差</span>
      <input
        key={cur[key]}
        type="text"
        inputMode="decimal"
        defaultValue={String(cur[key])}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (v !== cur[key]) save({ [key]: v });
        }}
        className="h-9 w-16 rounded-lg border border-slate-300 bg-white px-2 text-center text-base sm:text-sm"
        data-testid={`record-near-${key}`}
      />
      <span className="text-slate-600">% 以內</span>
    </label>
  );
  return (
    <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3" data-testid="record-near-settings">
      <p className="text-sm font-bold text-amber-900">接近紀錄的標示（成績公告、頒獎・司令台自動標出來）</p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {field('tight', '⭐ 逼近紀錄')}
        {field('near', '✨ 接近紀錄')}
      </div>
      <p className="text-xs text-amber-900/80">
        例：60M 紀錄 8.50 秒，差 1% 以內 = 8.58 秒以內；跳遠紀錄 4.00 公尺，差 3% 以內 = 3.88 公尺以上。⚡ 激戰：相鄰名次差 {CLOSE_RACE.track} 秒（田賽 {CLOSE_RACE.field * 100} 公分）以內。
      </p>
    </div>
  );
}
