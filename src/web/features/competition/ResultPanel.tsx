// 後台「成績公布・頒獎」的公布動作（P8、P9）：
//   公布／取消公布（usePublishToggle）、發公告（AnnounceButton：公布後另外按，文字先帶好可以改），
//   以及點項目從下方拉出的浮動面板（ResultPanel）：不用跳到成績登錄頁就能看名次、成績、照片並公布；可以收起成一條。
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Megaphone, PenLine, Radio, Undo2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  ANNOUNCEMENT_DURATIONS,
  announcementsOf,
  announcementsOfUnit,
  DEFAULT_DURATION_MINUTES,
  MAX_ANNOUNCEMENT_LENGTH,
  resultAnnouncementText,
  untilFromDuration,
  type Announcement,
} from '@shared/announcements';
import { awardPlacesOf, scoringRulesOf } from '@shared/competition';
import { isWholeClassRelay } from '@shared/draw';
import { meetRecordKey, meetRecordsOf } from '@shared/meetRecords';
import { boardTable } from '@shared/resultBoard';
import { itemKind, qualifiers, type UnitDef } from '@shared/results';
import { DEFAULT_QUALIFY_N } from '@shared/resultTypes';
import { newId } from '@shared/schedule';
import { peopleOf } from '@shared/sheets';
import type { Auth } from '../../services/api';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { saveSettings } from '../../stores/staff';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/Toast';
import { adminPath } from '../admin/sections';
import { BoardTable } from '../resultBoard/ResultsBoard';
import { unitProgress } from '../results/resultData';
import { PhotoThumb, PhotoViewer, ProgressChip } from '../results/ResultBits';

/** 公布／取消公布（先列出還沒做完的地方讓人確認） */
function usePublishToggle(def: UnitDef) {
  const unit = useResults((s) => s.units[def.id]);
  const progress = unitProgress(unit);
  const [busy, setBusy] = useState(false);
  const isPublished = unit?.status === 'published';

  const toggle = async () => {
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
          公布後大家都看得到成績，紀錄組就不能再修改（管理者仍可以改）。公布後可以再按「發公告」通知大家。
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
      toast(isPublished ? `已取消公布 ${def.label}` : `已公布 ${def.label}，要通知大家請按「發公告」`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失敗', 'error');
    } finally {
      setBusy(false);
    }
  };
  return { isPublished, busy, toggle, progress, unit };
}

export function PublishButton({ def }: { def: UnitDef }) {
  const { isPublished, busy, toggle } = usePublishToggle(def);
  return (
    <Button
      size="sm"
      variant={isPublished ? 'secondary' : 'success'}
      icon={isPublished ? <Undo2 className="size-3.5" /> : <Megaphone className="size-3.5" />}
      onClick={toggle}
      disabled={busy}
      data-testid="publish-button"
    >
      {isPublished ? '取消公布' : '公布'}
    </Button>
  );
}

/** 發公告（P9）：成績公布後才能按；發過的標「已發公告」，還可以再發 */
export function AnnounceButton({ def }: { def: UnitDef }) {
  const published = useResults((s) => s.units[def.id]?.status === 'published');
  const settings = useProject((s) => s.settings);
  const sent = announcementsOfUnit(announcementsOf(settings), def.id).length > 0;
  const [open, setOpen] = useState(false);
  if (!published) return null;
  return (
    <>
      <Button
        size="sm"
        variant={sent ? 'ghost' : 'primary'}
        icon={<Radio className="size-3.5" />}
        onClick={() => setOpen(true)}
        data-testid="announce-button"
        data-sent={sent || undefined}
      >
        {sent ? '已發公告' : '發公告'}
      </Button>
      {open && <AnnounceDialog def={def} onClose={() => setOpen(false)} />}
    </>
  );
}

function AnnounceDialog({ def, onClose }: { def: UnitDef; onClose: () => void }) {
  const [text, setText] = useState(() => resultAnnouncementText(def.label, def.round));
  const [minutes, setMinutes] = useState(DEFAULT_DURATION_MINUTES);
  const [busy, setBusy] = useState(false);
  const trimmed = text.trim();

  const send = async () => {
    if (!trimmed) return toast('公告內容不能空白', 'error');
    const now = Date.now();
    const until = untilFromDuration(now, minutes);
    const item: Announcement = {
      id: newId('ann'),
      text: trimmed.slice(0, MAX_ANNOUNCEMENT_LENGTH),
      link: 'results',
      ...(until !== undefined ? { until } : {}),
      createdAt: now,
      unitId: def.id,
    };
    setBusy(true);
    const ok = await saveSettings({ announcements: [item, ...announcementsOf(useProject.getState().settings)].slice(0, 30) });
    setBusy(false);
    if (ok) {
      toast('公告已發出，大家畫面最上方會看到', 'success');
      onClose();
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`發公告：${def.label}`}
      width="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" icon={<Radio className="size-4" />} onClick={send} disabled={busy || !trimmed} data-testid="announce-send">
            發公告
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="announce-dialog">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-700">公告內容（可以改）</span>
          <textarea
            value={text}
            maxLength={MAX_ANNOUNCEMENT_LENGTH}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
            data-testid="announce-text"
          />
          <span className="mt-0.5 block text-right text-xs text-slate-500">
            {text.length} / {MAX_ANNOUNCEMENT_LENGTH}
          </span>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-700">顯示多久</span>
          <select
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base"
          >
            {ANNOUNCEMENT_DURATIONS.map((d) => (
              <option key={d.minutes} value={d.minutes}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-slate-500">點公告會打開「成績公告」。要改或刪掉，到前台「設定 → 公告」。</p>
      </div>
    </Modal>
  );
}

/**
 * 浮動面板（P8）：固定在畫面下方，不擋住列表捲動；可以收起成一條、上一項／下一項切換。
 * 電腦版避開左邊的後台選單（14rem）。
 */
export function ResultPanel({
  def,
  auth,
  onClose,
  onPrev,
  onNext,
}: {
  def: UnitDef;
  auth: Auth;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const isDesktop = useIsDesktop();
  const [collapsed, setCollapsed] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const unit = useResults((s) => s.units[def.id]);
  const settings = useProject((s) => s.settings);
  const entries = useRoster((s) => s.entries);
  const progress = unitProgress(unit);
  const people = useMemo(() => peopleOf(def, entries), [def, entries]);
  const table = useMemo(
    () => (unit ? boardTable(def, unit, scoringRulesOf(settings), awardPlacesOf(settings), null, meetRecordsOf(settings)[meetRecordKey(def)] ?? null) : null),
    [def, unit, settings],
  );
  const rows = table ? [...table.main, ...table.rest] : [];

  return (
    <section
      aria-label={`${def.label} 成績`}
      data-testid="result-panel"
      data-unit-id={def.id}
      data-collapsed={collapsed || undefined}
      className={cn(
        'fixed right-0 bottom-0 z-40 flex flex-col rounded-t-2xl border border-b-0 border-slate-200 bg-white shadow-[0_-8px_30px_rgba(15,23,42,0.18)] pb-safe',
        isDesktop ? 'left-56 mx-6' : 'left-0',
        collapsed ? '' : 'max-h-[70dvh]',
      )}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-slate-100 px-2 py-1.5">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          data-testid="result-panel-toggle"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left hover:bg-slate-50"
        >
          {collapsed ? <ChevronUp className="size-5 shrink-0 text-slate-400" aria-hidden /> : <ChevronDown className="size-5 shrink-0 text-slate-400" aria-hidden />}
          <span className="min-w-0 truncate text-base font-bold text-slate-900">{def.label}</span>
          <ProgressChip progress={progress} className="shrink-0" />
        </button>
        {onPrev && (
          <button type="button" onClick={onPrev} aria-label="上一項" className="flex size-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100">
            <ArrowLeft className="size-5" aria-hidden />
          </button>
        )}
        {onNext && (
          <button type="button" onClick={onNext} aria-label="下一項" className="flex size-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100">
            <ArrowRight className="size-5" aria-hidden />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="關閉" data-testid="result-panel-close" className="flex size-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100">
          <X className="size-5" aria-hidden />
        </button>
      </header>
      {!collapsed && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {unit && unit.photos.length > 0 && (
              <div className="flex gap-2 overflow-x-auto px-3 py-2">
                {unit.photos.map((p) => (
                  <PhotoThumb key={p.id} photoId={p.id} auth={auth} onOpen={setViewing} className="size-16" />
                ))}
              </div>
            )}
            {rows.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">這個項目還沒有登錄成績。</p>
            ) : (
              <BoardTable rows={rows} people={people} showName={!isWholeClassRelay(def.item)} heat={def.round === 'heat'} classCode={null} />
            )}
          </div>
          <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2">
            <Link
              to={adminPath('record', { unit: def.id })}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <PenLine className="size-4" aria-hidden />
              修改成績
            </Link>
            <span className="flex-1" />
            <AnnounceButton def={def} />
            <PublishButton def={def} />
          </footer>
        </>
      )}
      <PhotoViewer url={viewing} title={`${def.label} 成績單`} onClose={() => setViewing(null)} />
    </section>
  );
}
