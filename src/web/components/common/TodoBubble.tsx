// 待辦小圓點（2026-12-02 使用者要求）：像 Messenger 聊天頭像，每一頁右下角都有，
// 圓裡寫組別簡稱（管理組「管」、公告組（司令台）「司」），紅底白字 = 還沒做的件數。
// 點開：管理組看每一組（往下滑依組別排）；各組只看自己這一組。沒做的依加入時間排，可以打勾、按「新增」加一項；
// 賽前準備依賽程自動列出的「印好檢錄表」也在這裡（2026-12-03 使用者要求），接在後面依賽程時間。
// 只有登入的人看得到（管理者、各組密碼、記錄組密碼）；導師、工作人員看不到。
// 通知：第一次看到小圓點時問要不要開通知（瀏覽器會跳出詢問，請按「允許」）；開了之後別人加待辦給你時跳通知
// （網頁開著才收得到；畫面在前面時改用畫面下方的提示）。邏輯在 shared/todoBubble.ts。
import { Bell, BellOff, Check, ChevronDown, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ADMIN_ACTOR, canTickGroup, PREP_TODO_TEXT_MAX, prepGroupsOf, prepTodoTextError, type PrepTodo } from '@shared/prepTodos';
import { newId } from '@shared/schedule';
import { bubbleAbbr, bubbleCount, bubbleLook, bubbleSections, newTodosToNotify, type BubbleFont, type BubbleSection } from '@shared/todoBubble';
import { usePrepTodoList, usePrepViewer } from '../../features/admin/usePrepChecklist';
import { staffAuth } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { KEYS, readString, writeString } from '../../services/storage';
import { usePrepTodos } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/Toast';

/**
 * 小圓點上的字用毛筆字「衡山毛筆」（作者放棄著作權，可自由使用；2026-12-03 使用者選：每組不同顏色，
 * 管、競、司楷書，記、成行書；對應表在 shared/todoBubble.ts 的 bubbleLook）。
 * 字型檔在 public/fonts/（只取組別名稱常用字，各約 50KB；沒有的字用系統楷書），@font-face 在 web/index.css。
 */
const FONT_FAMILY: Record<BubbleFont, string> = {
  kai: "'Kouzan Kai', 'DFKai-SB', 'BiauKai', serif",
  gyosho: "'Kouzan Gyosho', 'Kouzan Kai', 'DFKai-SB', 'BiauKai', serif",
};
const lookStyle = (abbr: string) => {
  const look = bubbleLook(abbr);
  return { fontFamily: FONT_FAMILY[look.font], backgroundColor: look.color };
};

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

/** 加入時間：今天只寫時間，其他寫日期 */
function whenText(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = new Date();
  return d.toDateString() === today.toDateString() ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getMonth() + 1}/${d.getDate()}`;
}

async function run(op: Parameters<ReturnType<typeof usePrepTodos.getState>['apply']>[0]): Promise<boolean> {
  try {
    await usePrepTodos.getState().apply(op);
    return true;
  } catch (err) {
    toast(err instanceof Error ? err.message : '沒辦法儲存', 'error');
    return false;
  }
}

/** 打勾：依賽程自動列出、雲端還沒有的項目（印好檢錄表）先新增再打勾 */
async function toggle(t: PrepTodo): Promise<void> {
  const tick = { op: 'toggle' as const, id: t.id, done: !t.done };
  if (t.auto !== 'new') return void (await run(tick));
  try {
    await usePrepTodos.getState().applyAll([{ op: 'add', id: t.id, text: t.text, groupId: t.groupId }, tick]);
  } catch (err) {
    toast(err instanceof Error ? err.message : '沒辦法儲存', 'error');
  }
}

/** 問要不要開通知：先說明，再讓瀏覽器問；被封鎖時說怎麼打開 */
async function askNotify(): Promise<void> {
  if (!canNotify()) {
    toast('這個瀏覽器不能跳通知（iPhone 要先「加入主畫面」再打開）', 'error');
    return;
  }
  if (Notification.permission === 'denied') {
    await confirmDialog({
      title: '通知被關掉了',
      message: '請到瀏覽器網址列左邊的鎖頭（或「設定 → 網站設定 → 通知」），把這個網站改成「允許」，再重新整理。',
      confirmText: '知道了',
      cancelText: '關閉',
    });
    return;
  }
  const ok = await confirmDialog({
    title: '開啟待辦通知',
    message: '別組（或管理組）加了待辦給你時，手機或電腦會跳通知提醒你。等一下瀏覽器會跳出詢問，請按「允許」。',
    confirmText: '好，開啟',
    cancelText: '先不要',
  });
  if (!ok) return;
  const result = await Notification.requestPermission();
  toast(result === 'granted' ? '已開啟通知' : '沒有開啟通知（之後可以在待辦清單上面再開）', result === 'granted' ? 'success' : 'info');
}

export function TodoBubble() {
  const viewer = usePrepViewer();
  const projectId = useSession((s) => s.projectId);
  const who = usePrepTodos((s) => s.who);
  // 各組待辦＋依賽程自動列出的「印好檢錄表」（要有名單才列得出來）
  const todos = usePrepTodoList();
  const loaded = usePrepTodos((s) => s.loaded);
  const settings = useProject((s) => s.settings);
  const groups = useMemo(() => prepGroupsOf(settings), [settings]);
  const sections = useMemo(() => bubbleSections(todos, groups, who), [todos, groups, who]);
  const count = bubbleCount(sections);
  const [open, setOpen] = useState(false);
  const drag = useBubbleDrag();

  // 登入的人：讀待辦（之後別的裝置改了由 WebSocket 推送，store 會自己重讀）
  useEffect(() => {
    if (!viewer) return;
    if (!usePrepTodos.getState().loaded) void usePrepTodos.getState().load();
    if (!useRoster.getState().loaded) void useRoster.getState().load(staffAuth());
  }, [viewer]);

  // 別人加了待辦給我：跳通知（畫面在前面時用提示）
  const prev = useRef<PrepTodo[] | null>(null);
  useEffect(() => {
    if (!loaded) {
      prev.current = null;
      return;
    }
    const fresh = newTodosToNotify(prev.current, sections, who);
    prev.current = todos;
    if (fresh.length === 0) return;
    const text = fresh.length === 1 ? fresh[0].text : `${fresh[0].text}…等 ${fresh.length} 項`;
    if (canNotify() && Notification.permission === 'granted' && document.hidden) {
      try {
        new Notification('新的待辦', { body: text, tag: 'prep-todo', icon: '/pwa-192.png' });
      } catch {
        // 有些手機瀏覽器只能從 Service Worker 跳通知：改用畫面提示
        toast(`新的待辦：${text}`);
      }
    } else toast(`新的待辦：${text}`);
  }, [loaded, todos, sections, who]);

  // 第一次看到小圓點：問一次要不要開通知（記在這台裝置）
  const visible = Boolean(viewer && who && sections.length > 0);
  useEffect(() => {
    // 自動測試（navigator.webdriver）不問，免得對話框擋住畫面
    if (!visible || !canNotify() || Notification.permission !== 'default' || navigator.webdriver) return;
    const key = KEYS.todoNotifyAsked(projectId);
    if (readString(key)) return;
    writeString(key, '1');
    const t = window.setTimeout(() => void askNotify(), 1500);
    return () => window.clearTimeout(t);
  }, [visible, projectId]);

  if (!visible) return null;
  const abbr = bubbleAbbr(sections, who);
  const admin = who === ADMIN_ACTOR;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!drag.consumeClick()) setOpen(true);
        }}
        {...drag.handlers}
        style={{ ...lookStyle(bubbleAbbr(sections, who)), transform: drag.lift ? `translateY(${-drag.lift}px)` : undefined }}
        title="點開看待辦；擋到東西時可以上下拖"
        aria-label={`待辦：還有 ${count} 項`}
        data-testid="todo-bubble"
        data-count={count}
        className={cn(
          'fixed right-3 z-30 flex size-16 touch-none items-center justify-center rounded-full border-2 border-white text-[40px] leading-none text-white shadow-lg shadow-slate-900/30 select-none print:hidden',
          'bottom-[calc(14rem+env(safe-area-inset-bottom,0px))] lg:right-6 lg:bottom-6',
          'active:brightness-90',
        )}
      >
        {abbr}
        {count > 0 && (
          <span
            className="absolute -top-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[13px] leading-none font-bold tabular-nums"
            data-testid="todo-bubble-count"
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={admin ? '各組待辦' : `${sections[0]?.name ?? ''}的待辦`} width="md">
        <TodoPanel sections={sections} who={who} />
      </Modal>
    </>
  );
}

/**
 * 上下拖（像 Messenger 的聊天頭像）：擋到按鈕時拖開，位置記在這台裝置（lift = 往上移幾 px）。
 * 拖超過 6px 才算拖，放開後那一下不算點擊。
 */
function useBubbleDrag() {
  const [lift, setLift] = useState(() => {
    const n = Number(readString(KEYS.todoBubbleLift));
    return Number.isFinite(n) ? n : 0;
  });
  const start = useRef<{ y: number; lift: number; min: number; max: number; moved: boolean } | null>(null);
  const suppress = useRef(false);
  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      // 可以往上移到離頂端 8px、往下移到離底部 8px
      start.current = { y: e.clientY, lift, min: lift - (window.innerHeight - rect.bottom - 8), max: lift + rect.top - 8, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const st = start.current;
      if (!st) return;
      const dy = st.y - e.clientY;
      if (!st.moved && Math.abs(dy) < 6) return;
      st.moved = true;
      setLift(Math.round(Math.min(st.max, Math.max(st.min, st.lift + dy))));
    },
    onPointerUp: () => {
      const st = start.current;
      start.current = null;
      if (!st?.moved) return;
      suppress.current = true;
      setLift((v) => {
        writeString(KEYS.todoBubbleLift, String(v));
        return v;
      });
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
  const consumeClick = () => {
    const s = suppress.current;
    suppress.current = false;
    return s;
  };
  return { lift, handlers, consumeClick };
}

function NotifyRow() {
  const [, rerender] = useState(0);
  if (!canNotify()) return null;
  const perm = Notification.permission;
  if (perm === 'granted')
    return (
      <p className="flex items-center gap-1.5 text-xs text-emerald-700" data-testid="todo-notify">
        <Bell className="size-3.5" aria-hidden />
        通知已開啟：別人加待辦給你時會跳通知（網頁開著時）
      </p>
    );
  return (
    <button
      type="button"
      onClick={() => void askNotify().then(() => rerender((n) => n + 1))}
      className="flex w-full items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm font-semibold text-amber-900"
      data-testid="todo-notify"
    >
      <BellOff className="size-4 shrink-0" aria-hidden />
      {perm === 'denied' ? '通知被關掉了：點這裡看怎麼打開' : '開啟通知：別人加待辦給你時提醒你'}
    </button>
  );
}

function TodoPanel({ sections, who }: { sections: BubbleSection[]; who: string | null }) {
  const [adding, setAdding] = useState<BubbleSection | null>(null);
  return (
    <div className="space-y-3" data-testid="todo-panel">
      <NotifyRow />
      {sections.map((s) => (
        <TodoSection key={s.key} section={s} who={who} many={sections.length > 1} onAdd={() => setAdding(s)} />
      ))}
      <p className="text-xs text-slate-500">完整清單（含自動檢查）在後台「賽前準備」。</p>
      {adding && <AddTodo section={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function TodoSection({ section: s, who, many, onAdd }: { section: BubbleSection; who: string | null; many: boolean; onAdd: () => void }) {
  const [showDone, setShowDone] = useState(false);
  const canTick = who !== null && canTickGroup(s.groupId, who);
  const left = s.pending.length + s.printing.length;
  return (
    <section className="rounded-xl border border-slate-200" data-testid="todo-section" data-group={s.key} aria-label={s.name}>
      <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
        {many && (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full text-base text-white" style={lookStyle(s.abbr)}>
            {s.abbr}
          </span>
        )}
        <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{s.name}</h3>
        <span className={cn('text-xs font-bold', left ? 'text-red-700' : 'text-emerald-700')} data-testid="todo-section-count">
          {left ? `還有 ${left} 項` : '都做完了'}
        </span>
        {canTick && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
            data-testid="todo-add"
          >
            <Plus className="size-4" aria-hidden />
            新增
          </button>
        )}
      </header>
      <ul className="divide-y divide-slate-100" data-testid="todo-pending">
        {s.pending.map((t) => (
          <TodoRow key={t.id} todo={t} canTick={canTick} />
        ))}
        {left === 0 && <li className="px-3 py-2 text-sm text-slate-500">沒有待辦</li>}
      </ul>
      {s.printing.length > 0 && (
        <>
          <h4 className="border-t border-slate-100 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900" data-testid="todo-printing-head">
            要印的檢錄表（依賽程，印好一張勾一張）・{s.printing.length} 張
          </h4>
          <ul className="divide-y divide-slate-100" data-testid="todo-printing">
            {s.printing.map((t) => (
              <TodoRow key={t.id} todo={t} canTick={canTick} />
            ))}
          </ul>
        </>
      )}
      {s.done.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            className="flex w-full items-center gap-1 border-t border-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500"
            data-testid="todo-show-done"
          >
            <ChevronDown className={cn('size-3.5 transition-transform', showDone && 'rotate-180')} aria-hidden />
            做完的 {s.done.length} 項
          </button>
          {showDone && (
            <ul className="divide-y divide-slate-100 bg-slate-50">
              {s.done.map((t) => (
                <TodoRow key={t.id} todo={t} canTick={canTick} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function TodoRow({ todo: t, canTick }: { todo: PrepTodo; canTick: boolean }) {
  return (
    <li className="flex items-start gap-2 px-3 py-2" data-testid="todo-row" data-done={t.done ? 'true' : 'false'}>
      <button
        type="button"
        disabled={!canTick}
        onClick={() => void toggle(t)}
        aria-label={t.done ? `取消完成：${t.text}` : `完成：${t.text}`}
        aria-pressed={t.done}
        className={cn(
          'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border-2',
          t.done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-400 bg-white',
          !canTick && 'opacity-50',
        )}
        data-testid="todo-tick"
      >
        {t.done && <Check className="size-4" aria-hidden />}
      </button>
      <span className={cn('min-w-0 flex-1 text-sm', t.done ? 'text-slate-500 line-through' : 'text-slate-900')}>{t.text}</span>
      {(t.done ? (t.doneAt ?? t.createdAt) : t.createdAt) > 0 && !t.auto && (
        <span className="shrink-0 text-xs text-slate-400 tabular-nums">{whenText(t.done ? (t.doneAt ?? t.createdAt) : t.createdAt)}</span>
      )}
    </li>
  );
}

/** 新增一項（小視窗） */
function AddTodo({ section: s, onClose }: { section: BubbleSection; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const error = prepTodoTextError(text);
    if (error) return toast(error, 'error');
    setBusy(true);
    const ok = await run({ op: 'add', id: newId('todo'), text: text.trim(), groupId: s.groupId });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <div
      className="fixed inset-x-3 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-50 mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
      role="dialog"
      aria-label={`新增${s.name}的待辦`}
      data-testid="todo-add-window"
    >
      <div className="mb-2 flex items-center gap-2">
        <h4 className="flex-1 text-sm font-bold text-slate-900">新增「{s.name}」的待辦</h4>
        <button type="button" onClick={onClose} aria-label="關閉" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
          <X className="size-4" />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex gap-2"
      >
        <input
          autoFocus
          value={text}
          maxLength={PREP_TODO_TEXT_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder="要做的事，例：借音響"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-base"
          data-testid="todo-add-input"
        />
        <Button type="submit" variant="primary" disabled={busy || !text.trim()} data-testid="todo-add-save">
          加入
        </Button>
      </form>
    </div>
  );
}
