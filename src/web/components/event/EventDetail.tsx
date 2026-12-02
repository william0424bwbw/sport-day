// I5：賽程細節（電腦版右側面板、手機版底部滑出面板共用）
// 內容：時間、檢錄、場地、裁判、器材、志工、公差、備註、附件；
// 管理者另有：編輯、複製、刪除、LiveControls
import { AlertTriangle, Copy, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ScheduleEvent } from '@shared/types';
import { equipmentLocationsOf, groupByLocation, NO_LOCATION_LABEL } from '@shared/equipment';
import { checkInOverlaps, checkInStart, eventStatus } from '@shared/schedule';
import { staffSource, studentRows, teacherRows } from '@shared/staff';
import { formatRange, minToTime } from '@shared/time';
import { useCanEdit } from '../../hooks/useCanEdit';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useDayNowMin } from '../../hooks/useDayNowMin';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { eventColor } from '../../ui/eventColors';
import { toast } from '../../ui/Toast';
import { STATUS_CLASS, STATUS_LABEL } from '../common/labels';
import { CheckInPlace, VenueNames } from '../venue/VenueMaps';
import { AttachmentList } from './Attachments';
import { LiveControls } from './LiveControls';
import { useAudienceLabel } from '../../hooks/useAudienceLabel';
import { useVisibility } from '../../hooks/useVisibility';
import { useCheckIn } from '../../hooks/useCheckIn';
import { EventDrawList } from '../../features/competition/EventDrawList';
import { EventResultsLink } from '../../features/resultBoard/EventResultsLink';

export interface EventDetailProps {
  eventId: string;
  /** 按下「編輯」：由呼叫端開啟 EventEditorModal */
  onEdit?: () => void;
  /** 刪除或關閉後通知呼叫端 */
  onClose?: () => void;
  /** 現場調度按鈕大小（預設：手機 large、電腦 compact） */
  liveSize?: 'large' | 'compact';
  /** 不顯示標題列（呼叫端的 Modal 已經顯示標題時使用） */
  hideTitle?: boolean;
}

/** hooks 要在 return 之前呼叫：賽程不存在時用的空白賽程 */
const PLACEHOLDER_EVENT = { id: '', dateId: '', venueIds: [], startMin: 0, endMin: 0, checkInOffsetMin: 0, linkPrev: false, title: '', color: '', referees: [], equipment: [], attachments: [] } satisfies ScheduleEvent;

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        {aside}
      </div>
      <div className="text-sm text-slate-700">{children}</div>
    </section>
  );
}

export function EventDetail({ eventId, onEdit, onClose, liveSize, hideTitle }: EventDetailProps) {
  const ev = useProject((s) => s.events.find((e) => e.id === eventId));
  const events = useProject((s) => s.events);
  const canEdit = useCanEdit();
  const isDesktop = useIsDesktop();
  const nowMin = useDayNowMin(ev?.dateId);
  const audience = useAudienceLabel(ev);
  const visibility = useVisibility();
  const checkIn = useCheckIn(ev ?? PLACEHOLDER_EVENT);
  const locations = equipmentLocationsOf(useProject((s) => s.settings));

  if (!ev) {
    return (
      <div data-testid="event-detail" className="p-4 text-sm text-slate-500">
        找不到這個賽程（可能已被刪除）
      </div>
    );
  }

  const color = eventColor(ev.color);
  const status = eventStatus(ev, nowMin);
  const ciStart = checkInStart(ev);
  const hasCheckIn = ciStart < ev.startMin;
  const overlap = checkInOverlaps(events, ev);
  // 依「設定 → 顯示設定」決定各身分看得到的欄位（管理者全部看得到）
  const show = visibility;
  // 器材依位置分組（發令、起點、終點…；見 shared/equipment.ts）
  const equipmentGroups = groupByLocation(ev.equipment || [], locations);
  const referees = teacherRows(ev);
  const studentStaff = studentRows(ev);
  const staffFromTitle = staffSource(ev, events)?.title ?? null;

  const duplicate = () => {
    const id = useProject.getState().duplicateEvent(ev.id);
    if (!id) return;
    useSession.getState().selectEvent(id);
    toast('已複製賽程方塊', 'success');
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: '刪除賽程？',
      message: `確定要刪除「${ev.title || '未命名賽程'}」嗎？刪除後無法復原。`,
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    useProject.getState().deleteEvent(ev.id);
    toast('已刪除該賽程方塊');
    onClose?.();
  };

  return (
    <div data-testid="event-detail" data-event-id={ev.id} className="space-y-4">
      {!hideTitle && (
        <div className={cn('rounded-xl border border-l-4 p-3', color.border, color.bg, color.text)}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn('rounded-md px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums', color.badge)}>
              {formatRange(ev.startMin, ev.endMin)}
            </span>
            <span className={cn('rounded-md px-1.5 py-0.5 text-xs font-bold', STATUS_CLASS[status])}>{STATUS_LABEL[status]}</span>
          </div>
          <h2 className="mt-1.5 text-lg font-bold leading-snug break-words">
            {ev.title || '未命名賽程'}
            {show.audience && audience && <span data-testid="audience-label" className="ml-1.5 inline-block rounded-md bg-indigo-50 px-1.5 py-0.5 align-middle text-xs font-bold text-indigo-700">{audience}</span>}
          </h2>
        </div>
      )}

      <EventResultsLink eventId={ev.id} onDone={onClose} />

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<Pencil className="size-4" />} onClick={onEdit} disabled={!onEdit}>
            編輯
          </Button>
          <Button icon={<Copy className="size-4" />} onClick={duplicate}>
            複製
          </Button>
          <Button variant="ghost" className="text-rose-600 hover:bg-rose-50" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>
            刪除
          </Button>
        </div>
      )}

      {canEdit && (
        <Section title="現場調度">
          <LiveControls eventId={ev.id} size={liveSize ?? (isDesktop ? 'compact' : 'large')} />
        </Section>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="font-semibold text-slate-600">比賽時間</dt>
        <dd className="font-mono tabular-nums">{formatRange(ev.startMin, ev.endMin)}</dd>
        {show.checkIn && (
          <>
            <dt className="font-semibold text-slate-600">檢錄</dt>
            <dd>
              {hasCheckIn ? (
                <span className="font-mono tabular-nums">
                  {formatRange(ciStart, ev.startMin)}
                  <span className="ml-1 font-sans text-slate-600">（提早 {ev.checkInOffsetMin} 分）</span>
                  {checkIn && (
                    <span className="mt-0.5 block font-sans font-semibold text-slate-800 empty:hidden" data-testid="detail-checkin-place">
                      <CheckInPlace event={ev} info={checkIn} prefix="檢錄地點：" />
                    </span>
                  )}
                </span>
              ) : (
                '無'
              )}
            </dd>
          </>
        )}
        {(ev.actualStartMin || ev.actualEndMin) && (
          <>
            <dt className="font-semibold text-slate-600">實際時間</dt>
            <dd className="font-mono tabular-nums">
              {ev.actualStartMin ? minToTime(ev.actualStartMin) : '—'} – {ev.actualEndMin ? minToTime(ev.actualEndMin) : '進行中'}
            </dd>
          </>
        )}
        {show.venues && (
          <>
            <dt className="font-semibold text-slate-600">場地</dt>
            <dd className="min-w-0 break-words">{ev.venueIds?.length ? <VenueNames event={ev} /> : '—'}</dd>
          </>
        )}
        <dt className="font-semibold text-slate-600">自動接續前一項</dt>
        <dd>{ev.linkPrev ? '是（前一項提早或延後時跟著移動）' : '否'}</dd>
      </dl>

      {show.checkIn && overlap && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>檢錄時段與同場地的前一項賽程重疊，請提醒選手在場邊等候或調整檢錄時間。</span>
        </div>
      )}

      {show.referees && (
      <Section title="裁判">
        {referees.length ? (
          <ul className="space-y-1">
            {referees.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">{r.role || '裁判'}</span>
                <span className="min-w-0 break-words">{r.name || '待定'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-500">尚未登錄裁判名單</p>
        )}
        {staffFromTitle && (
          <p className="mt-1 text-xs text-slate-500" data-testid="event-detail-staff-from">
            分工同「{staffFromTitle}」
          </p>
        )}
      </Section>
      )}

      {show.equipment && (
          <Section title="器材">
            {equipmentGroups.length === 1 && !equipmentGroups[0].location ? (
              // 都不分位置：和以前一樣列出來
              <ul className="list-inside list-disc space-y-0.5" data-testid="event-detail-equipment">
                {equipmentGroups[0].items.map((it) => (
                  <li key={it.index} className="break-words">{it.name}</li>
                ))}
              </ul>
            ) : equipmentGroups.length ? (
              // 有分位置：依位置分組，例如「發令：發令槍、旗子」
              <ul className="space-y-1" data-testid="event-detail-equipment">
                {equipmentGroups.map((g) => (
                  <li key={g.location || '-'} className="flex gap-2" data-testid={`event-detail-equipment-${g.location || 'none'}`}>
                    <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">
                      {g.location || NO_LOCATION_LABEL}
                    </span>
                    <span className="min-w-0 break-words">{g.items.map((it) => it.name).join('、')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-500">本項目無需額外搬運器材</p>
            )}
          </Section>
      )}
      {show.crew && (
          <Section title="志工與公差">
            <p>
              志工 {ev.volunteerCount || 0} 人：{ev.volunteerTask || '無特殊任務'}
            </p>
            <p>
              公差學生 {ev.studentCount || 0} 人：{ev.studentTask || '無特殊任務'}
            </p>
            {studentStaff.length > 0 && (
              <ul className="mt-1.5 space-y-1" data-testid="event-detail-student-staff">
                {studentStaff.map((r, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">{r.role || '公差'}</span>
                    <span className="min-w-0 break-words">{r.name || '待定'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
      )}

      {ev.id && <EventDrawList eventId={ev.id} dateId={ev.dateId} />}

      {show.laneNote && (
        <Section title="道次備註">
          {ev.laneNote ? <p className="whitespace-pre-wrap break-words">{ev.laneNote}</p> : <p className="text-slate-500">無</p>}
        </Section>
      )}

      {show.attachments && (
        <Section title="道次表／選手名單">
          <AttachmentList attachments={ev.attachments || []} titlePrefix={ev.title} />
        </Section>
      )}
    </div>
  );
}
