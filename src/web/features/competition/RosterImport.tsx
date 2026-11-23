// 選手名單（管理者）：從 Google 表單回覆匯入，依班級整份取代；匯入前預覽，匯錯可以復原。
// 名單陸續到齊：每次有新的班交表，再匯入一次就好（沒交的班不受影響）。
import { FileUp, Link2, RefreshCw, RotateCcw, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { classesOfGrade, GRADES } from '@shared/competition';
import {
  mergeRoster,
  NAME_MODES,
  nameModeOf,
  parseFormResponses,
  parseTable,
  type NameMode,
  type ParsedRoster,
  type RosterEntry,
} from '@shared/roster';
import { fetchSheetCsv } from '../../services/api';
import { readString, writeString } from '../../services/storage';
import { useProject } from '../../stores/project';
import { staffAuth } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useStaffIdentity } from '../../stores/staff';
import { useSession } from '../../stores/session';
import { Segmented } from '../../components/settings/Segmented';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

/** 試算表網址只記在這台裝置（設定是所有人都讀得到的，不放在那裡） */
const SHEET_URL_KEY = 'sport-day:v1:rosterSheetUrl';

type Source = 'link' | 'paste' | 'file';
const SOURCES: { id: Source; label: string }[] = [
  { id: 'link', label: 'Google 試算表' },
  { id: 'paste', label: '貼上' },
  { id: 'file', label: 'CSV 檔' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function RosterImport() {
  const isAdmin = useStaffIdentity().admin;
  const settings = useProject((s) => s.settings);
  const roster = useRoster();
  const [source, setSource] = useState<Source>('link');
  const [sheetUrl, setSheetUrl] = useState(() => readString(SHEET_URL_KEY) ?? '');
  const [pasted, setPasted] = useState('');
  const [preview, setPreview] = useState<ParsedRoster | null>(null);
  const [busy, setBusy] = useState(false);
  const [openClass, setOpenClass] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void useRoster.getState().load();
  }, []);

  const read = (text: string) => {
    const parsed = parseFormResponses(parseTable(text));
    setPreview(parsed);
    if (parsed.entries.length === 0) toast(parsed.warnings[0] ?? '沒有讀到任何選手', 'error');
  };

  const readSheet = async () => {
    if (!sheetUrl.trim()) return toast('請貼上 Google 試算表的網址', 'error');
    setBusy(true);
    try {
      const csv = await fetchSheetCsv(sheetUrl.trim(), staffAuth(), useSession.getState().projectId);
      writeString(SHEET_URL_KEY, sheetUrl.trim());
      read(csv);
    } catch (err) {
      toast(err instanceof Error ? err.message : '讀取失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) return toast('請在試算表選「檔案 → 下載 → 逗號分隔值 (.csv)」後再上傳', 'error');
    read(await file.text());
  };

  const doImport = async () => {
    if (!preview || preview.entries.length === 0) return;
    const ok = await confirmDialog({
      title: '匯入選手名單',
      message: `會用這次讀到的名單整份取代這 ${preview.classes.length} 班（共 ${preview.entries.length} 筆）。其他班不受影響，匯錯可以按「復原上一次匯入」。`,
      confirmText: '匯入',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await roster.replace(preview.classes, preview.entries);
      toast(`已匯入 ${preview.classes.length} 班、${res.inserted} 筆`, 'success');
      setPreview(null);
      setPasted('');
    } catch (err) {
      toast(err instanceof Error ? err.message : '匯入失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    const last = roster.lastImport;
    if (!last) return;
    const ok = await confirmDialog({
      title: '復原上一次匯入',
      message: `${formatTime(last.createdAt)} 匯入的 ${last.classes.length} 班會換回匯入前的名單。`,
      confirmText: '復原',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await roster.undo();
      toast(`已復原 ${res.classes.length} 班`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '復原失敗', 'error');
    }
  };

  return (
    <div className="space-y-5" data-testid="roster-import">
      <RosterStatus entries={roster.entries} settings={settings} openClass={openClass} onOpenClass={setOpenClass} />
      {roster.importedAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>最近匯入：{formatTime(roster.importedAt)}</span>
          {roster.lastImport && (
            <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={undo}>
              復原上一次匯入
            </Button>
          )}
        </div>
      )}

      {/* 匯入 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <h4 className="font-bold text-slate-800">匯入報名表單</h4>
        <p className="text-sm text-slate-600">
          用 Google 表單收的報名（一班一列）。名單還沒到齊也可以先匯入，之後再匯入一次，有交的班會整份更新，沒交的班不受影響。
        </p>
        <Segmented label="匯入方式" value={source} options={SOURCES} onChange={setSource} />
        {source === 'link' && (
          <div className="space-y-2">
            <input
              type="url"
              aria-label="Google 試算表網址"
              placeholder="https://docs.google.com/spreadsheets/d/…"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              className="block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
            <p className="text-xs text-slate-500">
              試算表要設成「知道連結的人都能查看」才讀得到。不想公開的話，改用「CSV 檔」：在試算表選「檔案 → 下載 → 逗號分隔值」。
            </p>
            <Button variant="primary" icon={<Link2 className="size-4" />} onClick={readSheet} disabled={busy}>
              {busy ? '讀取中…' : '讀取試算表'}
            </Button>
          </div>
        )}
        {source === 'paste' && (
          <div className="space-y-2">
            <textarea
              aria-label="貼上表單回覆"
              rows={5}
              placeholder="在試算表全選（含第一列欄名）→ 複製 → 貼在這裡"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              className="block w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs"
            />
            <Button variant="primary" icon={<RefreshCw className="size-4" />} onClick={() => read(pasted)} disabled={!pasted.trim()}>
              讀取
            </Button>
          </div>
        )}
        {source === 'file' && (
          <div>
            <input ref={fileRef} type="file" accept=".csv,text/csv,.tsv,text/plain" hidden data-testid="roster-file" onChange={(e) => void readFile(e.target.files?.[0])} />
            <Button variant="primary" icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>
              選擇 CSV 檔
            </Button>
          </div>
        )}
      </section>

      {preview && preview.entries.length > 0 && (
        <ImportPreview preview={preview} current={roster.entries} busy={busy} onCancel={() => setPreview(null)} onImport={doImport} />
      )}

      {/* 姓名顯示方式是個資設定：只有管理者能改 */}
      {isAdmin && <NameModeSetting mode={nameModeOf(settings)} />}
    </div>
  );
}

/** 各年級每班有沒有名單；點班級看名單 */
function RosterStatus({
  entries,
  settings,
  openClass,
  onOpenClass,
}: {
  entries: RosterEntry[];
  settings: ReturnType<typeof useProject.getState>['settings'];
  openClass: string | null;
  onOpenClass: (c: string | null) => void;
}) {
  const count = new Map<string, number>();
  for (const e of entries) count.set(e.classCode, (count.get(e.classCode) ?? 0) + 1);
  const grades = GRADES.map((g) => {
    // 班級設定沒填時，用名單裡有的班
    const set = classesOfGrade(settings, g.n);
    const fromRoster = [...count.keys()].filter((c) => Number(c[0]) === g.n);
    return { ...g, classes: [...new Set([...set, ...fromRoster])].sort() };
  }).filter((g) => g.classes.length > 0);
  const missing = grades.flatMap((g) => g.classes.filter((c) => !count.has(c)));
  const classCount = count.size;

  return (
    <section className="space-y-2" data-testid="roster-status">
      <h4 className="flex items-center gap-1.5 font-bold text-slate-800">
        <Users className="size-4 text-blue-600" aria-hidden />
        目前名單
      </h4>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">還沒有匯入名單</p>
      ) : (
        <p className="text-sm text-slate-700" data-testid="roster-summary">
          已匯入 <b>{classCount}</b> 班、<b>{entries.length}</b> 筆
          {missing.length > 0 && (
            <>
              ；還沒有名單：<span className="font-semibold text-rose-700">{missing.join('、')}</span>
            </>
          )}
        </p>
      )}
      {grades.length > 0 && (
        <div className="space-y-1.5">
          {grades.map((g) => (
            <div key={g.n} className="flex flex-wrap items-center gap-1.5">
              <span className="w-12 shrink-0 text-xs font-bold text-slate-500">{g.label}</span>
              {g.classes.map((c) => {
                const n = count.get(c) ?? 0;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onOpenClass(openClass === c ? null : c)}
                    disabled={n === 0}
                    aria-pressed={openClass === c}
                    title={n ? `${c}：${n} 筆，點一下看名單` : `${c}：還沒有名單`}
                    className={cn(
                      'min-h-8 rounded-lg border px-2 text-xs font-bold tabular-nums',
                      n === 0 && 'border-dashed border-slate-300 bg-white text-slate-400',
                      n > 0 && openClass !== c && 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
                      openClass === c && 'border-blue-500 bg-blue-600 text-white',
                    )}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {openClass && <ClassRoster entries={entries.filter((e) => e.classCode === openClass)} classCode={openClass} />}
    </section>
  );
}

const slotLabel = (e: RosterEntry) => (e.reserve ? `候補${e.slot - 4}` : `${e.slot}`);

function ClassRoster({ classCode, entries }: { classCode: string; entries: RosterEntry[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" data-testid="class-roster">
      <table className="w-full text-sm">
        <caption className="px-3 py-2 text-left text-sm font-bold text-slate-800">{classCode} 選手名單</caption>
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-1.5 text-left font-semibold">項目</th>
            <th className="px-2 py-1.5 text-left font-semibold">性別</th>
            <th className="px-2 py-1.5 text-left font-semibold">名額</th>
            <th className="px-2 py-1.5 text-left font-semibold">座號</th>
            <th className="px-3 py-1.5 text-left font-semibold">姓名</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} className="border-t border-slate-100">
              <td className="px-3 py-1.5 font-semibold">{e.item}</td>
              <td className="px-2 py-1.5">{e.gender}</td>
              <td className="px-2 py-1.5 tabular-nums">{slotLabel(e)}</td>
              <td className="px-2 py-1.5 tabular-nums">{e.seat ?? ''}</td>
              <td className="px-3 py-1.5">{e.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 匯入前預覽：讀到幾班幾筆、哪些班是新的、哪些班會被取代、看不懂的地方 */
function ImportPreview({
  preview,
  current,
  busy,
  onCancel,
  onImport,
}: {
  preview: ParsedRoster;
  current: RosterEntry[];
  busy: boolean;
  onCancel: () => void;
  onImport: () => void;
}) {
  const before = new Map<string, number>();
  for (const e of current) before.set(e.classCode, (before.get(e.classCode) ?? 0) + 1);
  const after = new Map<string, number>();
  for (const e of preview.entries) after.set(e.classCode, (after.get(e.classCode) ?? 0) + 1);
  const added = preview.classes.filter((c) => !before.has(c));
  const changed = preview.classes.filter((c) => before.has(c) && changedClass(current, preview.entries, c));
  const total = mergeRoster(current, preview).length;

  return (
    <section className="space-y-3 rounded-xl border-2 border-blue-300 bg-blue-50/50 p-3" data-testid="roster-preview">
      <h4 className="font-bold text-slate-800">預覽</h4>
      <ul className="space-y-1 text-sm text-slate-700">
        <li>
          讀到 <b>{preview.classes.length}</b> 班、<b>{preview.entries.length}</b> 筆
        </li>
        <li>
          新的班級（{added.length}）：{added.length ? added.join('、') : '沒有'}
        </li>
        <li>
          名單有變動（{changed.length}）：
          {changed.length ? changed.map((c) => `${c}（${before.get(c)}→${after.get(c)}）`).join('、') : '沒有'}
        </li>
        <li>匯入後全校共 {total} 筆</li>
      </ul>
      {preview.warnings.length > 0 && (
        <details className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" open={preview.warnings.length <= 5}>
          <summary className="cursor-pointer font-semibold">提醒（{preview.warnings.length}）</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {preview.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onCancel}>取消</Button>
        <Button variant="primary" onClick={onImport} disabled={busy}>
          匯入（取代這 {preview.classes.length} 班）
        </Button>
      </div>
    </section>
  );
}

function changedClass(current: RosterEntry[], incoming: RosterEntry[], classCode: string): boolean {
  const key = (list: RosterEntry[]) =>
    list
      .filter((e) => e.classCode === classCode)
      .map((e) => `${e.id}:${e.seat ?? ''}:${e.name}`)
      .sort()
      .join('|');
  return key(current) !== key(incoming);
}

/** 姓名顯示方式（導師、工作人員與沒登入的人）；管理者一律看全名 */
function NameModeSetting({ mode }: { mode: NameMode }) {
  return (
    <section className="space-y-2" data-testid="name-mode">
      <h4 className="font-bold text-slate-800">老師看到的學生姓名</h4>
      <Segmented
        label="姓名顯示方式"
        value={mode}
        options={NAME_MODES.map((m) => ({ id: m.id, label: `${m.label}（${m.hint}）` }))}
        onChange={(v) => useProject.getState().updateSettings({ rosterNameMode: v })}
      />
      <p className="text-xs text-slate-500">遮名或不顯示時，伺服器送出前就先處理好，不是只在畫面上蓋掉。管理者一律看全名。</p>
    </section>
  );
}
