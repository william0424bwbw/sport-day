// 公告管理（管理者）：新增、修改、刪除公告。存在專案設定，所有人即時看到。
// 主要用途：成績、複賽名單出來時通知大家到哪裡查看。顯示時間用「顯示多久」選，時間到自動消失。
import { Megaphone, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  ANNOUNCEMENT_DURATIONS,
  ANNOUNCEMENT_LINKS,
  announcementState,
  announcementsOf,
  DEFAULT_DURATION_MINUTES,
  isInternalLink,
  isSafeUrl,
  MAX_ANNOUNCEMENT_LENGTH,
  untilFromDuration,
  type Announcement,
} from '@shared/announcements';
import { newId } from '@shared/schedule';
import { useNow } from '../../hooks/useNow';
import { useProject } from '../../stores/project';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { SelectField, TextArea, TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';

/** 修改時「維持原本的結束時間」 */
const KEEP = -1;

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const linkLabel = (link?: string) => {
  const l = (link ?? '').trim();
  if (!l) return '';
  if (l === 'grade') return '點了到「年級賽程」';
  if (l === 'agenda') return '點了到「賽程清單」';
  if (l === 'results') return '點了到「成績公告」';
  if (l === 'champion') return '點了到「總錦標」';
  return `點了開啟 ${l}`;
};

interface Draft {
  id: string | null;
  text: string;
  linkType: string;
  url: string;
  minutes: number;
  /** 什麼時候開始顯示：立刻／預約 */
  when: 'now' | 'later';
  /** 預約時間（datetime-local 的值，例如 2026-12-14T08:00） */
  startLocal: string;
}

/** 毫秒 → datetime-local 的值（本地時間） */
const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** 預約時間預設：下一個整點 */
const nextHour = () => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return toLocalInput(d.getTime());
};

const emptyDraft = (): Draft => ({
  id: null,
  text: '',
  linkType: 'grade',
  url: '',
  minutes: DEFAULT_DURATION_MINUTES,
  when: 'now',
  startLocal: nextHour(),
});

/** 修改公告：把公告內容放回表單（還沒開始的預約公告保留預約時間） */
function draftOf(a: Announcement): Draft {
  const link = (a.link ?? '').trim();
  const isUrl = Boolean(link) && !isInternalLink(link);
  const scheduled = a.startAt !== undefined && a.startAt > Date.now();
  return {
    id: a.id,
    text: a.text,
    linkType: isUrl ? 'url' : link,
    url: isUrl ? link : '',
    minutes: KEEP,
    when: scheduled ? 'later' : 'now',
    startLocal: scheduled ? toLocalInput(a.startAt!) : nextHour(),
  };
}

/** 依表單內容新增或更新一則公告並存檔；有錯誤時回傳錯誤訊息 */
function saveDraft(draft: Draft, list: Announcement[]): string | null {
  const text = draft.text.trim();
  if (!text) return '請輸入公告內容';
  const link = draft.linkType === 'url' ? draft.url.trim() : draft.linkType;
  if (draft.linkType === 'url' && !isSafeUrl(link)) return '網址要以 http:// 或 https:// 開頭';
  const editing = draft.id ? list.find((a) => a.id === draft.id) : undefined;
  const now = Date.now();
  let startAt: number | undefined;
  if (draft.when === 'later') {
    startAt = new Date(draft.startLocal).getTime();
    if (!Number.isFinite(startAt)) return '請選預約的日期和時間';
    if (startAt <= now) return '預約時間要在現在之後；要馬上顯示請選「立刻顯示」';
  }
  // 顯示多久：從開始時間算（預約的從預約時間算）
  const until = draft.minutes === KEEP ? editing?.until : untilFromDuration(startAt ?? now, draft.minutes);
  if (startAt !== undefined && until !== undefined && until <= startAt) return '結束時間比開始時間早，請重新選「顯示多久」';
  const item: Announcement = {
    id: editing?.id ?? newId('ann'),
    text,
    ...(link ? { link } : {}),
    ...(startAt !== undefined ? { startAt } : {}),
    ...(until !== undefined ? { until } : {}),
    createdAt: editing?.createdAt ?? now,
  };
  const next = editing ? list.map((a) => (a.id === editing.id ? item : a)) : [item, ...list];
  useProject.getState().updateSettings({ announcements: next });
  return null;
}

export function AnnouncementManager() {
  const settings = useProject((s) => s.settings);
  // 雲端資料還沒載入完就發布，會被載入的資料蓋掉
  const loaded = useProject((s) => s.loaded);
  const list = announcementsOf(settings);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const now = useNow();
  const editing = draft.id ? list.find((a) => a.id === draft.id) : undefined;

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const save = (next: Announcement[]) => useProject.getState().updateSettings({ announcements: next });

  const submit = () => {
    const error = saveDraft(draft, list);
    if (error) return toast(error, 'error');
    toast(
      editing
        ? '已更新公告'
        : draft.when === 'later'
          ? `已預約公告，${formatTime(new Date(draft.startLocal).getTime())} 開始顯示`
          : '已發布公告，所有人畫面上方都會看到',
      'success',
    );
    setDraft(emptyDraft());
  };

  const edit = (a: Announcement) => setDraft(draftOf(a));

  const remove = async (a: Announcement) => {
    if (!(await confirmDialog({ title: '刪除公告', message: `確定刪除「${a.text}」？`, confirmText: '刪除', danger: true }))) return;
    save(list.filter((x) => x.id !== a.id));
    if (draft.id === a.id) setDraft(emptyDraft());
  };

  const keepLabel =
    editing?.until === undefined ? '維持原本（一直顯示）' : editing.until > now ? `維持原本（到 ${formatTime(editing.until)}）` : '維持原本（已過期）';

  return (
    <div className="space-y-4" data-testid="announcement-manager">
      <p className="text-sm text-slate-600">
        成績、複賽名單出來時發一則公告，電腦版在上方顯示黃色跑馬燈，手機版顯示黃色公告條，時間到自動消失。
      </p>

      {/* 新增／修改 */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <TextArea
          label={editing ? '修改公告' : '新增公告'}
          rows={2}
          maxLength={MAX_ANNOUNCEMENT_LENGTH}
          placeholder="例如：五年級 60M 預賽成績已公布，複賽名單請到「年級賽程」查看"
          value={draft.text}
          onChange={(e) => set({ text: e.target.value })}
          hint={`${draft.text.length}/${MAX_ANNOUNCEMENT_LENGTH} 字`}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="點了公告要去哪裡" value={draft.linkType} onChange={(e) => set({ linkType: e.target.value })}>
            {ANNOUNCEMENT_LINKS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </SelectField>
          <SelectField label="顯示多久" value={draft.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
            {editing && <option value={KEEP}>{keepLabel}</option>}
            {ANNOUNCEMENT_DURATIONS.map((d) => (
              <option key={d.minutes} value={d.minutes}>
                {editing ? `從現在起 ${d.minutes ? d.label : '一直顯示'}` : d.label}
              </option>
            ))}
          </SelectField>
        </div>
        {draft.linkType === 'url' && (
          <TextField label="網址" type="url" placeholder="https://" value={draft.url} onChange={(e) => set({ url: e.target.value })} />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="什麼時候開始顯示"
            value={draft.when}
            onChange={(e) => set({ when: e.target.value as Draft['when'] })}
            data-testid="announcement-when"
          >
            <option value="now">立刻顯示</option>
            <option value="later">預約時間</option>
          </SelectField>
          {draft.when === 'later' && (
            <TextField
              label="預約開始時間"
              type="datetime-local"
              value={draft.startLocal}
              onChange={(e) => set({ startLocal: e.target.value })}
              data-testid="announcement-start"
              hint="時間到才會出現在大家畫面上方，結束時間也從這個時間開始算"
            />
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {editing && <Button onClick={() => setDraft(emptyDraft())}>取消修改</Button>}
          <Button variant="primary" icon={<Megaphone className="size-4" />} onClick={submit} disabled={!loaded}>
            {editing ? '儲存修改' : '發布公告'}
          </Button>
        </div>
      </div>

      {/* 目前的公告 */}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-700">目前的公告（{list.length}）</h4>
        {list.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">還沒有公告</p>
        ) : (
          <ul className="space-y-2" data-testid="announcement-list">
            {list.map((a) => {
              const state = announcementState(a, now);
              const expired = state === 'expired';
              return (
                <li
                  key={a.id}
                  className={cn('flex items-start gap-2 rounded-xl border bg-white p-3', expired ? 'border-slate-200 opacity-60' : 'border-slate-300')}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words text-slate-900">{a.text}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {state === 'scheduled' && (
                        <span className="mr-1 rounded bg-sky-100 px-1.5 py-0.5 font-bold text-sky-800" data-testid="announcement-scheduled">
                          預約 {formatTime(a.startAt!)} 開始
                        </span>
                      )}
                      {expired ? '已過期（不再顯示）' : a.until === undefined ? '一直顯示' : `顯示到 ${formatTime(a.until)}`}
                      {linkLabel(a.link) && `・${linkLabel(a.link)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`修改「${a.text}」`}
                    onClick={() => edit(a)}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`刪除「${a.text}」`}
                    onClick={() => remove(a)}
                    className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
