// 競賽資料 → 成績（管理者）：設定紀錄組密碼、看各項目的登錄進度與蓋章成績單照片、公布成績。
// 紀錄組在 /record 輸入成績（見 features/results/RecordApp.tsx）。也可以印整個年級的成績記錄表、頒獎名單。
// 決賽項目可以手動改「頒獎梯次」（存在 settings.awardSlots，沒指定就自動對）。
import { Camera, Copy, ExternalLink, KeyRound, Megaphone, Printer, RefreshCw, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AWARD_OTHER, awardSlotsOf, GRADES } from '@shared/competition';
import { itemKind, qualifiers, type UnitDef } from '@shared/results';
import { DEFAULT_QUALIFY_N } from '@shared/resultTypes';
import { awardCeremonies, awardSlotResolver, type AwardSlot, type EventInfo } from '@shared/sheets';
import { getRecordPasswordMeta, setRecordPassword } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { unitProgress, useUnitDefs } from '../results/resultData';
import { PhotoThumb, PhotoViewer, ProgressChip } from '../results/ResultBits';
import { AwardPrint, RecordSheetPrint } from '../results/SheetPrint';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const recordUrl = (projectId: string, unitId?: string) => {
  const q = new URLSearchParams({ project: projectId });
  if (unitId) q.set('unit', unitId);
  return `/record?${q}`;
};

export function ResultsAdmin() {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));

  useEffect(() => {
    if (!token) return;
    void useResults.getState().load({ admin: token });
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, [token]);

  if (!token) {
    return <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">需要管理者密碼才能管理成績。</p>;
  }
  return (
    <div className="space-y-4" data-testid="results-admin">
      <RecordPasswordCard token={token} />
      <UnitsOverview token={token} />
    </div>
  );
}

function RecordPasswordCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [meta, setMeta] = useState<{ set: boolean; updatedAt: number | null } | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `${location.origin}${recordUrl(projectId)}`;

  useEffect(() => {
    let alive = true;
    getRecordPasswordMeta(projectId, token)
      .then((m) => alive && setMeta(m))
      .catch(() => alive && setMeta(null));
    return () => {
      alive = false;
    };
  }, [projectId, token]);

  const save = async (value: string | null) => {
    setBusy(true);
    try {
      const m = await setRecordPassword(projectId, value, token);
      setMeta(m);
      setPassword('');
      toast(value === null ? '已停用紀錄組密碼' : '已儲存紀錄組密碼', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '儲存失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    const ok = await confirmDialog({
      title: '停用紀錄組密碼',
      message: '停用後，紀錄組就不能再登錄成績（已登錄的成績不會不見）。之後可以再設定新密碼。',
      confirmText: '停用',
      danger: true,
    });
    if (ok) await save(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('已複製網址', 'success');
    } catch {
      toast('無法複製，請手動選取網址', 'error');
    }
  };

  const valid = password.trim().length >= 4 && password.trim().length <= 64;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" data-testid="record-password-card" aria-label="紀錄組密碼設定">
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound className="size-4 text-slate-500" aria-hidden />
        <h3 className="text-sm font-bold text-slate-800">紀錄組密碼</h3>
        <span
          data-testid="record-password-status"
          className={cn('rounded-full px-2 py-0.5 text-xs font-bold', meta?.set ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500')}
        >
          {meta === null ? '讀取中…' : meta.set ? `已設定${meta.updatedAt ? `（${formatTime(meta.updatedAt)}）` : ''}` : '未設定'}
        </span>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void save(password.trim());
        }}
      >
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={meta?.set ? '輸入新密碼（4 個字以上）' : '設定密碼（4 個字以上）'}
          aria-label="紀錄組密碼"
          autoComplete="off"
          maxLength={64}
          className="min-h-11 min-w-0 flex-1 basis-full rounded-xl sm:basis-48 border border-slate-300 bg-white px-3 text-base"
        />
        <Button type="submit" variant="primary" disabled={busy || !valid}>
          {meta?.set ? '更換密碼' : '儲存'}
        </Button>
        {meta?.set && (
          <Button variant="ghost" onClick={disable} disabled={busy} className="text-rose-700">
            停用
          </Button>
        )}
      </form>
      <div className="space-y-2 rounded-lg bg-slate-50 p-2.5 text-sm text-slate-600">
        <p>把「紀錄組密碼」和下面的網址給紀錄組老師，用手機或電腦打開就能登錄成績、拍照上傳蓋章成績單。成績要按「公布」後大家才看得到。</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 basis-56 truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700" data-testid="record-url">
            {url}
          </code>
          <Button size="sm" icon={<Copy className="size-3.5" />} onClick={copy}>
            複製
          </Button>
          <a
            href={recordUrl(projectId)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center gap-1 rounded-xl bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            打開成績登錄頁
          </a>
        </div>
      </div>
    </section>
  );
}

function UnitsOverview({ token }: { token: string }) {
  const defs = useUnitDefs();
  const units = useResults((s) => s.units);
  const loading = useResults((s) => s.loading);
  const error = useResults((s) => s.error);
  const grades = useMemo(() => GRADES.filter((g) => defs.some((d) => d.grade === g.n)), [defs]);
  const [picked, setPicked] = useState<number | null>(null);
  const [printing, setPrinting] = useState<'record' | 'awards' | null>(null);
  const grade = picked ?? grades[0]?.n ?? 6;
  const list = defs.filter((d) => d.grade === grade);
  const published = (g: number) => defs.filter((d) => d.grade === g && units[d.id]?.status === 'published').length;
  const { ceremonies, slotOf } = useAwardSlots();

  return (
    <section className="space-y-3" aria-label="各項目成績">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="選擇年級">
        {(grades.length ? grades : GRADES).map((g) => {
          const n = defs.filter((d) => d.grade === g.n).length;
          return (
            <button
              key={g.n}
              type="button"
              onClick={() => setPicked(g.n)}
              aria-pressed={grade === g.n}
              disabled={n === 0}
              className={cn(
                'min-h-10 rounded-xl border px-3 text-sm font-bold disabled:opacity-40',
                grade === g.n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {g.label}
              {n > 0 && <span className="ml-1 text-xs font-semibold opacity-80">{published(g.n)}/{n}</span>}
            </button>
          );
        })}
        <Button
          size="sm"
          variant="ghost"
          icon={<RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />}
          onClick={() => void useResults.getState().load({ admin: token })}
          className="ml-auto"
        >
          重新整理
        </Button>
      </div>
      {defs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            icon={<Printer className="size-3.5" />}
            onClick={() => setPrinting((p) => (p === 'record' ? null : 'record'))}
            aria-expanded={printing === 'record'}
          >
            列印本年級成績記錄表
          </Button>
          <Button
            size="sm"
            icon={<Trophy className="size-3.5" />}
            onClick={() => setPrinting((p) => (p === 'awards' ? null : 'awards'))}
            aria-expanded={printing === 'awards'}
          >
            頒獎名單
          </Button>
        </div>
      )}
      {printing === 'record' && (
        <RecordSheetPrint key={grade} defs={list} title={`${GRADES[grade - 1].label} 成績記錄表`} onClose={() => setPrinting(null)} />
      )}
      {printing === 'awards' && <AwardPrint key={grade} grade={grade} onClose={() => setPrinting(null)} />}
      {error && <p className="text-sm font-semibold text-rose-700">{error}</p>}
      {defs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          還沒有比賽項目：先到「選手名單」匯入名單。
        </p>
      ) : (
        <ul className="space-y-2" data-testid="admin-unit-list">
          {list.map((d) => (
            <AdminUnitRow key={d.id} def={d} token={token} award={d.round === 'final' && ceremonies.length > 0 ? { ceremonies, slot: slotOf(d) } : null} />
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">年級按鈕上的數字：已公布／全部項目。公布前請對照蓋章成績單照片。</p>
    </section>
  );
}

/** 頒獎梯次：所有頒獎賽程、每個決賽單位放在哪一梯（手動指定優先） */
function useAwardSlots() {
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const venues = useProject((s) => s.venues);
  const settings = useProject((s) => s.settings);
  return useMemo(
    () => ({
      ceremonies: awardCeremonies({ events, days, venues }),
      slotOf: awardSlotResolver({ events, days, awardSlots: awardSlotsOf(settings) }),
    }),
    [events, days, venues, settings],
  );
}

/** 改一個決賽單位的頒獎梯次（'' = 自動） */
function setAwardSlot(unitId: string, value: string) {
  const store = useProject.getState();
  const next = { ...awardSlotsOf(store.settings) };
  if (value) next[unitId] = value;
  else delete next[unitId];
  store.updateSettings({ awardSlots: next });
}

function AwardSlotSelect({ def, ceremonies, slot }: { def: UnitDef; ceremonies: EventInfo[]; slot: AwardSlot }) {
  const titleOf = (id: string | null) => (id ? (ceremonies.find((c) => c.eventId === id)?.title ?? '其他') : '其他');
  const value = !slot.manual ? '' : slot.eventId ?? AWARD_OTHER;
  return (
    <label className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
      <Trophy className="size-3.5 shrink-0 text-amber-600" aria-hidden />
      <span className="shrink-0">頒獎梯次</span>
      <select
        value={value}
        onChange={(e) => setAwardSlot(def.id, e.target.value)}
        aria-label={`${def.label} 頒獎梯次`}
        data-testid="award-slot-select"
        className={cn(
          'min-h-9 min-w-0 flex-1 rounded-lg border bg-white px-2 text-base font-normal text-slate-800 sm:max-w-96 sm:flex-none sm:text-sm',
          slot.manual ? 'border-amber-400 bg-amber-50' : 'border-slate-300',
        )}
      >
        <option value="">自動：{titleOf(slot.autoId)}</option>
        {ceremonies.map((c) => (
          <option key={c.eventId} value={c.eventId}>
            {c.title}（{c.time}）
          </option>
        ))}
        <option value={AWARD_OTHER}>其他</option>
      </select>
    </label>
  );
}

function AdminUnitRow({ def, token, award }: { def: UnitDef; token: string; award: { ceremonies: EventInfo[]; slot: AwardSlot } | null }) {
  const projectId = useSession((s) => s.projectId);
  const unit = useResults((s) => s.units[def.id]);
  const progress = unitProgress(unit);
  const [showPhotos, setShowPhotos] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isPublished = unit?.status === 'published';

  const togglePublish = async () => {
    const warnings: string[] = [];
    if (!isPublished) {
      const missing = progress.total - progress.filled;
      if (!unit || progress.total === 0) warnings.push('這個項目還沒有登錄成績。');
      else if (itemKind(def.item) === 'field') {
        if (!unit.rows.some((r) => r.place !== null)) warnings.push('還沒有填任何名次。');
      } else if (missing > 0) warnings.push(`還有 ${missing} 位沒有成績。`);
      if (unit && def.round === 'heat') {
        const q = qualifiers(def.item, unit.rows, unit.qualifyN ?? DEFAULT_QUALIFY_N);
        if (q.tieAtCutoff.length) warnings.push(`最後一個晉級名額有 ${q.tieAtCutoff.length} 人同分，還沒決定誰晉級。`);
      }
      if (progress.photos === 0) warnings.push('還沒有上傳蓋章成績單照片。');
    }
    const ok = await confirmDialog({
      title: isPublished ? `取消公布：${def.label}` : `公布：${def.label}`,
      message: isPublished ? (
        '取消後大家就看不到這個項目的成績，紀錄組可以再修改。'
      ) : (
        <>
          公布後大家都看得到成績，紀錄組就不能再修改（管理者仍可以改）。
          {warnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 font-semibold text-amber-800">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </>
      ),
      confirmText: isPublished ? '取消公布' : '公布',
      danger: isPublished,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await useResults.getState().publish(def.id, !isPublished);
      toast(isPublished ? `已取消公布 ${def.label}` : `已公布 ${def.label}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="rounded-xl border border-slate-200 bg-white px-3 py-2" data-testid="admin-unit" data-unit-id={def.id}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="min-w-0 flex-1 basis-40">
          <span className="block truncate font-bold text-slate-900">{def.label}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <ProgressChip progress={progress} />
            {unit && unit.updatedAt > 0 && progress.state !== 'none' && <span>最後修改 {formatTime(unit.updatedAt)}{unit.updatedBy === 'admin' ? '（管理者）' : ''}</span>}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            icon={<Camera className="size-3.5" />}
            onClick={() => setShowPhotos((v) => !v)}
            disabled={progress.photos === 0}
            aria-expanded={showPhotos}
            aria-label={`${def.label} 照片 ${progress.photos} 張`}
          >
            照片 {progress.photos}
          </Button>
          <a
            href={recordUrl(projectId, def.id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            打開
          </a>
          <Button
            size="sm"
            variant={isPublished ? 'secondary' : 'success'}
            icon={isPublished ? <Undo2 className="size-3.5" /> : <Megaphone className="size-3.5" />}
            onClick={togglePublish}
            disabled={busy}
          >
            {isPublished ? '取消公布' : '公布'}
          </Button>
        </span>
      </div>
      {award && <AwardSlotSelect def={def} ceremonies={award.ceremonies} slot={award.slot} />}
      {showPhotos && unit && unit.photos.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-2">
          {unit.photos.map((p) => (
            <li key={p.id}>
              <PhotoThumb photoId={p.id} auth={{ admin: token }} onOpen={setViewing} />
            </li>
          ))}
        </ul>
      )}
      <PhotoViewer url={viewing} title={`${def.label} 成績單`} onClose={() => setViewing(null)} />
    </li>
  );
}
