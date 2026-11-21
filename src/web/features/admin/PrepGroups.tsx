// 賽前準備的「各組待辦」：一組一塊（管理組在最前面），各有自己的進度條。
// 各組只能勾、加自己這一組的待辦；只能改、刪自己這一組加的。管理者什麼都能做。
// 還沒有待辦的組別自動顯示建議（按「加入」才存）；有待辦之後按「看建議」才顯示。
import { Lightbulb, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  ADMIN_ACTOR,
  ADMIN_GROUP_NAME,
  canChangeTodo,
  canTickGroup,
  PREP_SUGGESTIONS,
  PREP_TODO_TEXT_MAX,
  prepTodoTextError,
  suggestionKey,
  type PrepActor,
  type PrepGroup,
  type PrepOp,
  type PrepTodo,
} from '@shared/prepTodos';
import { newId } from '@shared/schedule';
import { usePrepTodos } from '../../stores/prep';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { percentOf, type GroupBlock, type Progress } from './prep';

export function ProgressBar({ progress, label, big, testId }: { progress: Progress; label: string; big?: boolean; testId?: string }) {
  // 還沒有任何項目：進度條空著，不要看起來像「全部完成」
  const pct = progress.total > 0 ? percentOf(progress) : 0;
  const done = progress.total > 0 && progress.done === progress.total;
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
        className={cn('min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100', big ? 'h-3' : 'h-2')}
      >
        <div className={cn('h-full rounded-full transition-all', done ? 'bg-emerald-500' : 'bg-violet-500')} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn('shrink-0 font-bold tabular-nums', big ? 'text-base text-slate-900' : 'text-sm text-slate-600')} data-testid={testId}>
        {progress.total > 0 ? `${progress.done} / ${progress.total}` : '還沒有項目'}
      </span>
    </div>
  );
}

/** 做一個動作；不能做或失敗時跳出提示 */
async function run(op: PrepOp): Promise<boolean> {
  try {
    await usePrepTodos.getState().apply(op);
    return true;
  } catch (err) {
    toast(err instanceof Error ? err.message : '沒辦法儲存', 'error');
    return false;
  }
}

/** 誰的名字：admin = 管理者，其他 = 組別名稱 */
const actorName = (who: PrepActor | undefined, groups: readonly PrepGroup[]) =>
  who === ADMIN_ACTOR ? '管理者' : (groups.find((g) => g.id === who)?.name ?? '');

export function GroupTodoBlock({ block, who, groups }: { block: GroupBlock; who: PrepActor | null; groups: readonly PrepGroup[] }) {
  const canTick = who !== null && canTickGroup(block.groupId, who);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [showSuggestions, setShowSuggestions] = useState<boolean | null>(null);
  const have = new Set(block.todos.map((t) => t.text.trim()));
  const suggestions = (PREP_SUGGESTIONS[suggestionKey(block.groupId)] ?? []).filter((s) => !have.has(s));
  // 還沒有待辦：自動顯示建議（不會自動存）；有了之後按「看建議」才顯示
  const suggestionsOpen = canTick && suggestions.length > 0 && (showSuggestions ?? block.todos.every((t) => t.auto));
  const complete = block.progress.total > 0 && block.progress.done === block.progress.total;

  const add = async (text: string) => {
    const error = prepTodoTextError(text);
    if (error) return toast(error, 'error');
    if (await run({ op: 'add', id: newId('todo'), text: text.trim(), groupId: block.groupId })) setDraft('');
  };

  const addAll = async () => {
    for (const s of suggestions) if (!(await run({ op: 'add', id: newId('todo'), text: s, groupId: block.groupId }))) return;
    setShowSuggestions(false);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const error = prepTodoTextError(editing.text);
    if (error) return toast(error, 'error');
    if (await run({ op: 'edit', id: editing.id, text: editing.text.trim() })) setEditing(null);
  };

  /** 打勾：依賽程自動列出、雲端還沒有的項目先新增再打勾 */
  const toggle = async (t: PrepTodo) => {
    const tick = { op: 'toggle' as const, id: t.id, done: !t.done };
    if (t.auto !== 'new') return void (await run(tick));
    try {
      await usePrepTodos.getState().applyAll([{ op: 'add', id: t.id, text: t.text, groupId: t.groupId }, tick]);
    } catch (err) {
      toast(err instanceof Error ? err.message : '沒辦法儲存', 'error');
    }
  };

  const remove = async (t: PrepTodo) => {
    if (await confirmDialog({ title: '刪除這項待辦？', message: `「${t.text}」`, confirmText: '刪除', danger: true })) await run({ op: 'delete', id: t.id });
  };

  return (
    <section
      className={cn('rounded-2xl border bg-white p-4', canTick ? 'border-violet-300 ring-1 ring-violet-100' : 'border-slate-200')}
      aria-label={block.name}
      data-testid="prep-group"
      data-group={block.key}
      data-can-tick={canTick ? 'true' : 'false'}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h4 className="text-base font-bold text-slate-900">{block.name}</h4>
        {block.leader && (
          <span className="text-sm font-semibold text-slate-600" data-testid="prep-group-leader">
            組長：{block.leader}
          </span>
        )}
        {complete && <span className="text-xs font-bold text-emerald-700">全部完成</span>}
        {canTick && <span className="ml-auto rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-700">你可以勾這一組</span>}
      </div>
      {block.duty && (
        <p className="mt-0.5 text-sm text-slate-500" data-testid="prep-group-duty">
          {block.duty}
        </p>
      )}
      {block.progress.total > 0 && (
        <div className="mt-2" data-testid="prep-group-progress">
          <ProgressBar progress={block.progress} label={`${block.name}進度`} />
        </div>
      )}

      {block.todos.length === 0 && !suggestionsOpen && (
        <p className="mt-2 text-sm text-slate-500" data-testid="prep-todos-empty">
          還沒有待辦。
        </p>
      )}

      {block.todos.length > 0 && (
        <ul className="mt-3 space-y-2">
          {block.todos.map((t) => {
            const canChange = who !== null && !t.auto && canChangeTodo(t, who);
            const by = t.done ? actorName(t.doneBy, groups) : '';
            return (
              <li
                key={t.id}
                data-testid="prep-todo"
                data-done={t.done ? 'true' : 'false'}
                data-auto={t.auto ? 'true' : undefined}
                className={cn('flex min-h-11 items-center gap-2 rounded-xl border px-2 py-1', t.done ? 'border-emerald-200 bg-white' : 'border-amber-300 bg-amber-50')}
              >
                {editing?.id === t.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2 py-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveEdit();
                    }}
                  >
                    <input
                      autoFocus
                      value={editing.text}
                      maxLength={PREP_TODO_TEXT_MAX}
                      onChange={(e) => setEditing({ id: t.id, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      aria-label="待辦內容"
                      data-testid="prep-todo-edit-input"
                      className="min-h-11 min-w-0 flex-1 basis-48 rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm"
                    />
                    <span className="flex gap-1">
                      <Button type="submit" variant="primary" data-testid="prep-todo-edit-save">
                        儲存
                      </Button>
                      <Button variant="ghost" onClick={() => setEditing(null)}>
                        取消
                      </Button>
                    </span>
                  </form>
                ) : (
                  <>
                    <label className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-1', canTick && 'cursor-pointer')}>
                      <input
                        type="checkbox"
                        checked={t.done}
                        disabled={!canTick}
                        onChange={() => void toggle(t)}
                        data-testid="prep-todo-check"
                        className="size-5 shrink-0 accent-emerald-600"
                      />
                      <span className="min-w-0">
                        <span className={cn('break-words', t.done ? 'text-slate-500 line-through' : 'font-semibold text-slate-900')}>{t.text}</span>
                        {by && <span className="ml-1.5 text-xs text-slate-400">（{by}勾的）</span>}
                        {t.auto && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1 text-[11px] font-semibold text-slate-500" title="依賽程自動列出，賽程改了會跟著變">
                            自動列出
                          </span>
                        )}
                      </span>
                    </label>
                    {canChange && (
                      <span className="flex shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditing({ id: t.id, text: t.text })}
                          aria-label={`修改「${t.text}」`}
                          data-testid="prep-todo-edit"
                          className="inline-flex size-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                        >
                          <Pencil className="size-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => void remove(t)}
                          aria-label={`刪除「${t.text}」`}
                          data-testid="prep-todo-delete"
                          className="inline-flex size-11 items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </span>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canTick && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add(draft);
          }}
        >
          <input
            value={draft}
            maxLength={PREP_TODO_TEXT_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`新增${block.groupId === null ? ADMIN_GROUP_NAME : block.name}的待辦`}
            aria-label={`新增${block.name}的待辦`}
            data-testid="prep-todo-input"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm"
          />
          <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={!draft.trim()} data-testid="prep-todo-add">
            新增
          </Button>
        </form>
      )}

      {canTick && suggestions.length > 0 && block.todos.length > 0 && (
        <button
          type="button"
          onClick={() => setShowSuggestions(!suggestionsOpen)}
          aria-expanded={suggestionsOpen}
          data-testid="prep-suggestions-toggle"
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-violet-700 hover:bg-violet-50"
        >
          <Lightbulb className="size-4" aria-hidden />
          {suggestionsOpen ? '收起建議' : '看建議'}
        </button>
      )}

      {suggestionsOpen && (
        <div className="mt-3 rounded-xl border border-dashed border-violet-300 bg-violet-50/50 p-3" data-testid="prep-suggestions">
          <div className="flex flex-wrap items-center gap-2">
            <Lightbulb className="size-4 shrink-0 text-violet-600" aria-hidden />
            <span className="text-sm font-bold text-slate-800">建議的待辦（按「加入」才會存）</span>
            {suggestions.length > 1 && (
              <Button variant="secondary" className="ml-auto" onClick={() => void addAll()} data-testid="prep-suggestions-all">
                全部加入
              </Button>
            )}
          </div>
          <ul className="mt-2 space-y-1.5">
            {suggestions.map((s) => (
              <li key={s} className="flex min-h-11 items-center gap-2 rounded-lg bg-white px-3 py-1" data-testid="prep-suggestion">
                <span className="min-w-0 flex-1 text-sm text-slate-700">{s}</span>
                <Button
                  variant="ghost"
                  icon={<Plus className="size-4" />}
                  onClick={() => void add(s)}
                  aria-label={`加入「${s}」`}
                  className="shrink-0 text-violet-700"
                >
                  加入
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
