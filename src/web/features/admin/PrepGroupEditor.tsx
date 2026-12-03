// 賽前準備的「管理組別」（只有管理者看得到）：各組的名稱、組長、權責，以及各組登入用的密碼。
// 名稱、組長、權責存在專案設定 settings.prepGroups（按「儲存組別」才存）；
// 密碼存在雲端的機密資料（不放在大家都讀得到的設定裡），按「設定密碼」立刻生效。
// 記錄組（預設的那一組）也可以直接用記錄組密碼登入。
// 每一組有「複製連結」（正式版、練習場各一條）：打開就是後台登入、已經選好這一組，只要輸入密碼。
import { ChevronDown, ChevronRight, Copy, KeyRound, Link2, Plus, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  PREP_GROUP_DUTY_MAX,
  PREP_GROUP_LEADER_MAX,
  PREP_GROUP_NAME_MAX,
  PREP_GROUPS_MAX,
  PREP_PASSWORD_MAX,
  PREP_PASSWORD_MIN,
  prepGroupsOf,
  prepGroupsSchema,
  RECORD_GROUP_ID,
  type PrepGroup,
} from '@shared/prepTodos';
import { officialIdOf, practiceIdOf } from '@shared/practice';
import { newId } from '@shared/schedule';
import { fetchPrepPasswords, putPrepPassword } from '../../services/api';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

const inputCls = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm';

/** 給某一組的後台登入連結（打開就選好這一組） */
const groupLoginUrl = (origin: string, projectId: string, groupId: string) =>
  `${origin}/admin?project=${encodeURIComponent(projectId)}&as=${encodeURIComponent(groupId)}`;

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`已複製${what}`, 'success');
  } catch {
    window.prompt('無法自動複製，請手動複製這個連結：', text);
  }
}

/** 某一組的分享連結：正式版、練習場 */
function GroupLinks({ group, projectId }: { group: PrepGroup; projectId: string }) {
  const official = officialIdOf(projectId);
  const practice = practiceIdOf(official);
  const url = groupLoginUrl(location.origin, official, group.id);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5" data-testid="prep-group-links">
      <Link2 className="size-4 shrink-0 text-slate-400" aria-hidden />
      <span className="text-sm font-semibold text-slate-700">給{group.name}的連結</span>
      <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copyText(url, `${group.name}的連結（正式版）`)} data-testid="prep-group-copy-link">
        複製連結（正式版）
      </Button>
      {practice && (
        <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyText(groupLoginUrl(location.origin, practice, group.id), `${group.name}的連結（練習場）`)}>
          練習場連結
        </Button>
      )}
      <span className="basis-full text-xs text-slate-500">打開就是後台登入、已經選好{group.name}，只要輸入這一組的密碼。</span>
    </div>
  );
}

export function PrepGroupEditor() {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  const projectId = useSession((s) => s.projectId);
  const settings = useProject((s) => s.settings);
  const loaded = useProject((s) => s.loaded);
  const saved = prepGroupsOf(settings);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PrepGroup[] | null>(null);
  const [passwords, setPasswords] = useState<Record<string, { set: boolean }>>({});
  const [pwDraft, setPwDraft] = useState<Record<string, string>>({});
  const list = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);

  const loadPasswords = useCallback(async () => {
    if (!token) return;
    try {
      setPasswords(await fetchPrepPasswords(projectId, token));
    } catch {
      // 讀不到（離線）：先當作都還沒設定
    }
  }, [token, projectId]);

  // 一打開頁面就讀（收起時標題也要顯示還有幾組沒設密碼）；點開時再讀一次最新的
  useEffect(() => {
    void Promise.resolve().then(loadPasswords);
  }, [open, loadPasswords]);

  if (!token) return null;
  const missing = saved.filter((g) => !passwords[g.id]?.set).length;

  const change = (id: string, patch: Partial<PrepGroup>) => setDraft(list.map((g) => (g.id === id ? { ...g, ...patch } : g)));

  const save = () => {
    const clean = list.map((g) => ({
      id: g.id,
      name: g.name.trim(),
      ...(g.leader?.trim() ? { leader: g.leader.trim() } : {}),
      ...(g.duty?.trim() ? { duty: g.duty.trim() } : {}),
    }));
    const r = prepGroupsSchema.safeParse(clean);
    if (!r.success) return toast(r.error.issues[0]?.message ?? '組別有問題', 'error');
    if (new Set(clean.map((g) => g.name)).size !== clean.length) return toast('組別名稱不能重複', 'error');
    useProject.getState().updateSettings({ prepGroups: clean });
    setDraft(null);
    toast('組別已儲存', 'success');
  };

  const remove = async (g: PrepGroup) => {
    const ok = await confirmDialog({
      title: `刪除「${g.name}」？`,
      message: '這一組的待辦會移到「管理組」，這一組的密碼也會停用。按「儲存組別」後才會生效。',
      confirmText: '刪除',
      danger: true,
    });
    if (ok) setDraft(list.filter((x) => x.id !== g.id));
  };

  const setPassword = async (groupId: string, password: string | null) => {
    try {
      await putPrepPassword(projectId, token, groupId, password);
      setPwDraft((d) => ({ ...d, [groupId]: '' }));
      await loadPasswords();
      toast(password === null ? '已停用這一組的密碼' : '密碼已設定，請交給這一組的組長', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '沒辦法設定密碼', 'error');
    }
  };

  // 儲存組別時：被刪掉的組別一起停用密碼
  const saveAll = async () => {
    const removed = saved.filter((g) => !list.some((x) => x.id === g.id) && passwords[g.id]?.set);
    save();
    for (const g of removed) await putPrepPassword(projectId, token, g.id, null).catch(() => undefined);
    if (removed.length) await loadPasswords();
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white" aria-label="管理組別" data-testid="prep-group-editor">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="prep-group-editor-toggle"
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-slate-50"
      >
        <Users className="size-5 shrink-0 text-violet-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-900">管理組別與各組密碼（只有管理者看得到）</span>
          <span className="block text-sm text-slate-500">各組的名稱、組長、權責；在這裡設定各組登入用的密碼</span>
        </span>
        {missing > 0 ? (
          <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-800" data-testid="prep-password-missing">
            還有 {missing} 組沒設密碼
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-sm font-bold text-emerald-800" data-testid="prep-password-missing">
            密碼都設好了
          </span>
        )}
        {open ? <ChevronDown className="size-5 shrink-0 text-slate-400" aria-hidden /> : <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />}
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <p className="text-sm text-slate-600">
每一組設一個密碼，再按「複製連結」，把連結和密碼一起傳給組長。組員打開連結、輸入密碼，就會進到自己這一組的後台。記錄組也可以用記錄組密碼。
          </p>
          <ul className="space-y-3">
            {list.map((g) => (
              <li key={g.id} className="space-y-2 rounded-xl border border-slate-200 p-3" data-testid="prep-group-edit" data-group={g.id}>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-600">組別名稱</span>
                    <input
                      value={g.name}
                      maxLength={PREP_GROUP_NAME_MAX}
                      onChange={(e) => change(g.id, { name: e.target.value })}
                      className={inputCls}
                      data-testid="prep-group-name"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-600">組長（可以不填）</span>
                    <input
                      value={g.leader ?? ''}
                      maxLength={PREP_GROUP_LEADER_MAX}
                      placeholder="例：王老師"
                      onChange={(e) => change(g.id, { leader: e.target.value })}
                      className={inputCls}
                      data-testid="prep-group-leader-input"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-600">權責（這一組負責什麼）</span>
                  <input
                    value={g.duty ?? ''}
                    maxLength={PREP_GROUP_DUTY_MAX}
                    onChange={(e) => change(g.id, { duty: e.target.value })}
                    className={inputCls}
                    data-testid="prep-group-duty-input"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="size-4 shrink-0 text-slate-400" aria-hidden />
                  <span className="text-sm font-semibold text-slate-700" data-testid="prep-group-password-state">
                    {passwords[g.id]?.set ? '已設定密碼' : '還沒設定密碼'}
                    {g.id === RECORD_GROUP_ID ? '（也可以用記錄組密碼）' : ''}
                  </span>
                  {saved.some((x) => x.id === g.id) ? (
                    <form
                      className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-auto"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const pw = (pwDraft[g.id] ?? '').trim();
                        if (pw.length < PREP_PASSWORD_MIN) return toast(`密碼需要 ${PREP_PASSWORD_MIN}～${PREP_PASSWORD_MAX} 個字`, 'error');
                        void setPassword(g.id, pw);
                      }}
                    >
                      <input
                        type="text"
                        autoComplete="off"
                        value={pwDraft[g.id] ?? ''}
                        maxLength={PREP_PASSWORD_MAX}
                        placeholder={`新密碼（${PREP_PASSWORD_MIN} 個字以上）`}
                        onChange={(e) => setPwDraft((d) => ({ ...d, [g.id]: e.target.value }))}
                        aria-label={`${g.name}的新密碼`}
                        className={`${inputCls} min-w-0 flex-1`}
                        data-testid="prep-group-password-input"
                      />
                      <Button type="submit" variant="secondary" data-testid="prep-group-password-set">
                        設定密碼
                      </Button>
                      {passwords[g.id]?.set && (
                        <Button variant="ghost" onClick={() => void setPassword(g.id, null)}>
                          停用
                        </Button>
                      )}
                    </form>
                  ) : (
                    <span className="text-xs text-slate-500">先按「儲存組別」，再設定密碼</span>
                  )}
                  <button
                    type="button"
                    onClick={() => void remove(g)}
                    aria-label={`刪除「${g.name}」`}
                    data-testid="prep-group-delete"
                    className="ml-auto inline-flex size-11 items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
                {saved.some((x) => x.id === g.id) && <GroupLinks group={g} projectId={projectId} />}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              icon={<Plus className="size-4" />}
              disabled={list.length >= PREP_GROUPS_MAX}
              onClick={() => setDraft([...list, { id: newId('grp'), name: `新的組別 ${list.length + 1}` }])}
              data-testid="prep-group-add"
            >
              新增組別
            </Button>
            <Button variant="primary" disabled={!dirty || !loaded} onClick={() => void saveAll()} data-testid="prep-group-save">
              儲存組別
            </Button>
            {dirty && (
              <Button variant="ghost" onClick={() => setDraft(null)}>
                取消修改
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
