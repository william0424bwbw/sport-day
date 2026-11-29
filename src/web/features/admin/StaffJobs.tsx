// P6／P7 分工（只有管理者看得到）：後台的工作（選手名單、抽籤分組、成績登錄…）各由哪一組負責。
// 「分工」區塊列出目前的分工和各組看得到的頁面；按「分工問答」用卡片一題一題選：
//   一張卡一個工作，點 A／B／C 組（或「只有管理者」），可以當場新增組別；左右滑、按鍵盤左右鍵換卡；最後一張是總表，按「儲存分工」才存。
// 分工存在 settings.staffJobs（只存和預設不同的），新增的組別存在 settings.prepGroups；伺服器也依同一份設定決定各組能不能寫入。
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, MessagesSquare, Plus, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PREP_GROUP_NAME_MAX, PREP_GROUPS_MAX, prepGroupsOf, type PrepGroup } from '@shared/prepTodos';
import { jobOwners, STAFF_JOBS, staffJobsSetting, type StaffJobId } from '@shared/staffJobs';
import { newId } from '@shared/schedule';
import { useProject } from '../../stores/project';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/Toast';
import { sectionsForJobs } from './sections';

type Owners = Record<StaffJobId, string | null>;

/** 選項的代號：A、B、C… */
const letter = (i: number) => String.fromCharCode(65 + i);

/** 組別名稱；null = 只有管理者 */
const ownerName = (id: string | null, groups: readonly PrepGroup[]) => (id === null ? '只有管理者' : (groups.find((g) => g.id === id)?.name ?? '只有管理者'));

/** 一組看得到的頁面（賽前準備＋分到的工作） */
function pagesOf(groupId: string, owners: Owners): string[] {
  const jobs = STAFF_JOBS.filter((j) => owners[j.id] === groupId).map((j) => j.id);
  return sectionsForJobs(jobs).map((s) => s.label);
}

/** 後台賽前準備頁的「分工」區塊 */
export function StaffJobsSection() {
  const settings = useProject((s) => s.settings);
  const groups = prepGroupsOf(settings);
  const owners = jobOwners(settings);
  const [open, setOpen] = useState(false);
  const [quiz, setQuiz] = useState(false);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white" aria-label="分工" data-testid="staff-jobs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="staff-jobs-toggle"
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-slate-50"
      >
        <ShieldCheck className="size-5 shrink-0 text-violet-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-900">分工：各組看得到哪些頁面（只有管理者看得到）</span>
          <span className="block text-sm text-slate-500">抽籤、成績登錄、成績公布…各由哪一組負責</span>
        </span>
        {open ? <ChevronDown className="size-5 shrink-0 text-slate-400" aria-hidden /> : <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />}
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-4">
          <p className="text-sm leading-relaxed text-slate-600">
            每一組用自己的組別密碼登入後台，看得到「賽前準備」和分給這一組的頁面，別組的頁面打不開，雲端也不讓它存。「班級」「系統」只有管理者能用。
          </p>
          <Button variant="primary" icon={<MessagesSquare className="size-4" />} onClick={() => setQuiz(true)} data-testid="staff-quiz-open">
            分工問答（一題一題選）
          </Button>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-bold text-slate-800">每個工作由誰負責</h4>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="staff-job-list">
                {STAFF_JOBS.map((j) => (
                  <li key={j.id} className="flex items-center gap-2 px-3 py-2 text-sm" data-job={j.id}>
                    <span className="min-w-0 flex-1 font-semibold text-slate-800">{j.label}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-xs font-bold',
                        owners[j.id] === null ? 'bg-slate-100 text-slate-600' : 'bg-violet-50 text-violet-700',
                      )}
                      data-testid="staff-job-owner"
                    >
                      {ownerName(owners[j.id], groups)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="mb-2 text-sm font-bold text-slate-800">各組登入後看得到的頁面</h4>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="staff-group-pages">
                {groups.map((g) => (
                  <li key={g.id} className="px-3 py-2 text-sm" data-group={g.id}>
                    <span className="font-semibold text-slate-800">{g.name}</span>
                    <span className="ml-2 text-slate-600">{pagesOf(g.id, owners).join('、')}</span>
                  </li>
                ))}
                <li className="px-3 py-2 text-sm">
                  <span className="font-semibold text-slate-800">管理者</span>
                  <span className="ml-2 text-slate-600">全部</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}
      {quiz && <StaffJobQuiz onClose={() => setQuiz(false)} />}
    </section>
  );
}

/** 分工問答：一張卡一個工作，最後一張是總表 */
export function StaffJobQuiz({ onClose }: { onClose: () => void }) {
  const settings = useProject((s) => s.settings);
  const [groups, setGroups] = useState<PrepGroup[]>(() => prepGroupsOf(settings));
  const [owners, setOwners] = useState<Owners>(() => jobOwners(settings));
  const [index, setIndex] = useState(0);
  const total = STAFF_JOBS.length;
  const summary = index >= total;
  const job = STAFF_JOBS[Math.min(index, total - 1)];
  const added = groups.filter((g) => !prepGroupsOf(settings).some((x) => x.id === g.id));

  const go = (next: number) => setIndex(Math.max(0, Math.min(total, next)));
  // 點了選項：記下來，稍等一下自動換下一題（看得到選了哪一個）
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
  }, []);
  const pick = (id: string | null) => {
    setOwners((o) => ({ ...o, [job.id]: id }));
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => setIndex((i) => Math.min(total, i + 1)), 280);
  };

  const addGroup = (name: string): boolean => {
    const n = name.trim();
    if (!n) return false;
    const error =
      n.length > PREP_GROUP_NAME_MAX
        ? `組別名稱最多 ${PREP_GROUP_NAME_MAX} 個字`
        : groups.some((g) => g.name === n)
          ? '已經有這個組別了'
          : groups.length >= PREP_GROUPS_MAX
            ? `組別最多 ${PREP_GROUPS_MAX} 組`
            : null;
    if (error) {
      toast(error, 'error');
      return false;
    }
    const g: PrepGroup = { id: newId('grp'), name: n };
    setGroups((list) => [...list, g]);
    pick(g.id);
    return true;
  };

  // 鍵盤左右鍵換卡
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(total, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  // 左右滑換卡
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    go(dx < 0 ? index + 1 : index - 1);
  };

  const save = () => {
    const patch: Record<string, unknown> = { staffJobs: staffJobsSetting(owners, groups) };
    if (added.length) patch.prepGroups = groups;
    useProject.getState().updateSettings(patch);
    toast(added.length ? `分工已儲存；新的組別（${added.map((g) => g.name).join('、')}）記得到「管理組別」設定密碼` : '分工已儲存', 'success');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      variant="fullscreen"
      width="xl"
      title="分工問答"
      footer={
        <>
          <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => go(index - 1)} disabled={index === 0} data-testid="staff-quiz-prev">
            上一題
          </Button>
          <span className="flex-1" />
          {summary ? (
            <Button variant="primary" icon={<Check className="size-4" />} onClick={save} data-testid="staff-quiz-save">
              儲存分工
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => go(index + 1)} data-testid="staff-quiz-next">
              {index === total - 1 ? '看總表' : '下一題'}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          )}
        </>
      }
    >
      <div className="mx-auto max-w-xl space-y-4 select-none" onPointerDown={onPointerDown} onPointerUp={onPointerUp} data-testid="staff-quiz">
        <ol className="flex items-center justify-center gap-1.5" aria-label="進度">
          {STAFF_JOBS.map((j, i) => (
            <li key={j.id}>
              <button
                type="button"
                onClick={() => go(i)}
                aria-label={`第 ${i + 1} 題：${j.label}`}
                aria-current={i === index ? 'step' : undefined}
                className={cn('block h-2.5 rounded-full transition-all', i === index ? 'w-6 bg-violet-600' : 'w-2.5 bg-slate-300 hover:bg-slate-400')}
              />
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => go(total)}
              aria-label="總表"
              aria-current={summary ? 'step' : undefined}
              className={cn('block h-2.5 rounded-full transition-all', summary ? 'w-6 bg-emerald-600' : 'w-2.5 bg-slate-300 hover:bg-slate-400')}
            />
          </li>
        </ol>

        {summary ? (
          <QuizSummary owners={owners} groups={groups} onJump={go} />
        ) : (
          <div key={job.id} className="space-y-4 rounded-3xl border border-slate-200 bg-gradient-to-b from-violet-50 to-white p-5 shadow-sm" data-testid="staff-quiz-card" data-job={job.id}>
            <p className="text-sm font-bold text-violet-700">
              第 {index + 1} / {total} 題・{job.label}
            </p>
            <h3 className="text-xl font-black leading-snug text-slate-900">{job.question}</h3>
            <p className="text-sm leading-relaxed text-slate-600">{job.detail}</p>
            <ul className="space-y-2" role="radiogroup" aria-label={job.question}>
              {groups.map((g, i) => (
                <li key={g.id}>
                  <Choice
                    badge={letter(i)}
                    label={g.name}
                    hint={g.leader ? `組長 ${g.leader}` : g.duty}
                    selected={owners[job.id] === g.id}
                    onClick={() => pick(g.id)}
                  />
                </li>
              ))}
              <li>
                <Choice badge="—" label="只有管理者" hint="各組都看不到這一頁" selected={owners[job.id] === null} onClick={() => pick(null)} muted />
              </li>
            </ul>
            <NewGroupForm onAdd={addGroup} />
            <p className="text-center text-xs text-slate-400">左右滑或按「上一題／下一題」換卡</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Choice({ badge, label, hint, selected, onClick, muted }: { badge: string; label: string; hint?: string; selected: boolean; onClick: () => void; muted?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      data-testid="staff-quiz-choice"
      className={cn(
        'flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-3 py-2 text-left transition-colors',
        selected ? 'border-violet-600 bg-violet-600 text-white shadow' : 'border-slate-200 bg-white text-slate-800 hover:border-violet-300 active:bg-violet-50',
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl text-base font-black',
          selected ? 'bg-white text-violet-700' : muted ? 'bg-slate-100 text-slate-500' : 'bg-violet-100 text-violet-700',
        )}
        aria-hidden
      >
        {selected ? <Check className="size-5" /> : badge}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{label}</span>
        {hint && <span className={cn('block truncate text-xs', selected ? 'text-violet-100' : 'text-slate-500')}>{hint}</span>}
      </span>
    </button>
  );
}

function NewGroupForm({ onAdd }: { onAdd: (name: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-slate-300 text-sm font-bold text-slate-600 hover:border-violet-400 hover:text-violet-700"
        data-testid="staff-quiz-add-group"
      >
        <Plus className="size-4" aria-hidden />
        新增組別（例如成績登錄組、頒獎組、司令台組）
      </button>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (onAdd(name)) {
      setName('');
      setOpen(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input
        autoFocus
        value={name}
        maxLength={PREP_GROUP_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        placeholder="新組別的名稱"
        aria-label="新組別的名稱"
        className="min-h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-violet-500 focus:ring-2 focus:ring-violet-500 focus:outline-none"
        data-testid="staff-quiz-new-group"
      />
      <Button type="submit" variant="primary" disabled={!name.trim()}>
        新增並選這組
      </Button>
    </form>
  );
}

function QuizSummary({ owners, groups, onJump }: { owners: Owners; groups: readonly PrepGroup[]; onJump: (i: number) => void }) {
  return (
    <div className="space-y-4 rounded-3xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white p-5 shadow-sm" data-testid="staff-quiz-summary">
      <h3 className="text-xl font-black text-slate-900">分工總表</h3>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {STAFF_JOBS.map((j, i) => (
          <li key={j.id}>
            <button type="button" onClick={() => onJump(i)} className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-sm hover:bg-slate-50" data-job={j.id}>
              <span className="min-w-0 flex-1 font-semibold text-slate-800">{j.label}</span>
              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-bold', owners[j.id] === null ? 'bg-slate-100 text-slate-600' : 'bg-violet-50 text-violet-700')}>
                {ownerName(owners[j.id], groups)}
              </span>
              <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div>
        <h4 className="mb-2 text-sm font-bold text-slate-800">各組登入後看得到</h4>
        <ul className="space-y-1 text-sm">
          {groups.map((g) => (
            <li key={g.id}>
              <span className="font-semibold text-slate-800">{g.name}：</span>
              <span className="text-slate-600">{pagesOf(g.id, owners).join('、')}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-slate-500">按「儲存分工」才會生效；點上面的工作可以回去改。</p>
    </div>
  );
}
