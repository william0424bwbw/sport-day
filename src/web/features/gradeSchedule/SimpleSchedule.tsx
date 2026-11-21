// 簡易賽程表（海報版）：某個受眾、某個範圍的賽程，一張 A4 直式；可以改標題後列印、另存 PDF 或存成圖片。
// 只列時間、項目（與受眾）、場地、檢錄，欄位一樣遵守「顯示設定」。
// 列印時只印 #print-root（見 index.css 的 @media print）。
import { ImageDown, Printer } from 'lucide-react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audiencesOf, formatAudiences, hasAudience } from '@shared/blocks';
import type { GradeDay } from '@shared/gradeSchedule';
import { checkInStart } from '@shared/schedule';
import { checkInPlaceOf } from '@shared/venueInfo';
import { formatRange, minToTime } from '@shared/time';
import { venueNames } from '../../components/common/labels';
import { useMeetName } from '../../hooks/useMeetName';
import { useVisibility } from '../../hooks/useVisibility';
import { useProject } from '../../stores/project';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/Toast';
import { A4Preview } from '../A4Preview';
import { saveNodeAsImage } from '../saveImage';
import { venueText } from './venueText';
import { EventRosterList } from './EventRosterList';
import type { RosterEntry } from '@shared/roster';
import { refereeDuties } from '@shared/refereeSchedule';

export function SimpleScheduleDialog({
  open,
  onClose,
  audienceLabel,
  range,
  groups,
  classCode = null,
  rosterEntries = [],
  hiddenFinals = 0,
  refereeName = null,
}: {
  open: boolean;
  onClose: () => void;
  audienceLabel: string;
  range: string;
  groups: GradeDay[];
  /** 選了班級：每個項目下面列出本班選手 */
  classCode?: string | null;
  rosterEntries?: RosterEntry[];
  /** 選了班級時隱藏的「本班沒有晉級的決賽」筆數（表格最後註明） */
  hiddenFinals?: number;
  /** 選了裁判：每個項目標出他的職務 */
  refereeName?: string | null;
}) {
  // 預設標題：活動名稱＋年級／班級（沒填活動名稱時「五年級 運動會賽程表」）
  const meetName = useMeetName();
  const defaultTitle = meetName ? meetName + '　' + `${audienceLabel} 賽程表` : `${audienceLabel} 運動會賽程表`;
  const defaultSubtitle = range === '全部' ? '' : range;
  const [title, setTitle] = useState(defaultTitle);
  const [subtitle, setSubtitle] = useState(defaultSubtitle);
  // 換了年級或範圍就用新的預設標題
  const [key, setKey] = useState(`${audienceLabel}|${range}|${meetName}`);
  if (key !== `${audienceLabel}|${range}|${meetName}`) {
    setKey(`${audienceLabel}|${range}|${meetName}`);
    setTitle(defaultTitle);
    setSubtitle(defaultSubtitle);
  }
  const imageRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);

  const saveImage = async () => {
    if (!imageRef.current || saving) return;
    setSaving(true);
    try {
      const name = `${(title.trim() || defaultTitle).replace(/[\\/:*?"<>|]/g, '')}.png`;
      const result = await saveNodeAsImage(imageRef.current, name);
      if (result === 'downloaded') toast('已存成圖片（在「下載」資料夾）', 'success');
    } catch {
      toast('存成圖片失敗，請改用「列印／另存 PDF」', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="簡易賽程表（A4）" width="2xl" variant="fullscreen">
      <div className="space-y-4" data-testid="simple-schedule">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-60 text-sm font-semibold text-slate-700">
            標題
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-normal"
            />
          </label>
          <label className="min-w-0 flex-1 basis-40 text-sm font-semibold text-slate-700">
            副標題（可留白）
            <input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-normal"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<ImageDown className="size-4" />} onClick={saveImage} disabled={saving}>
              {saving ? '產生圖片中…' : '存成圖片'}
            </Button>
            <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
              列印／另存 PDF
            </Button>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          標題只用在這次輸出，不會存檔。「存成圖片」在手機上會打開分享選單，可以存到相簿或直接傳 LINE。
          要存成 PDF，在列印視窗的「目的地」選「另存為 PDF」。
        </p>

        {/* 預覽：模擬 A4 紙張 */}
        <A4Preview testId="simple-preview">
          <SimpleScheduleSheet title={title} subtitle={subtitle} groups={groups} classCode={classCode} rosterEntries={rosterEntries} hiddenFinals={hiddenFinals} refereeName={refereeName} />
        </A4Preview>
      </div>

      {open &&
        createPortal(
          <div id="print-root" className="hidden print:block">
            <SimpleScheduleSheet title={title} subtitle={subtitle} groups={groups} classCode={classCode} rosterEntries={rosterEntries} hiddenFinals={hiddenFinals} refereeName={refereeName} />
          </div>,
          document.body,
        )}
      {/* 存成圖片用的原尺寸副本：放在畫面外，不受預覽縮放影響 */}
      {open &&
        createPortal(
          <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] print:hidden">
            <div ref={imageRef} className="w-[210mm] bg-white p-[12mm]" data-testid="simple-image-source">
              <SimpleScheduleSheet title={title} subtitle={subtitle} groups={groups} classCode={classCode} rosterEntries={rosterEntries} hiddenFinals={hiddenFinals} refereeName={refereeName} />
            </div>
          </div>,
          document.body,
        )}
    </Modal>
  );
}

/** 紙本內容（預覽與列印共用） */
export function SimpleScheduleSheet({
  title,
  subtitle,
  groups,
  classCode = null,
  rosterEntries = [],
  hiddenFinals = 0,
  refereeName = null,
}: {
  title: string;
  subtitle: string;
  groups: GradeDay[];
  classCode?: string | null;
  rosterEntries?: RosterEntry[];
  /** 選了班級時隱藏的「本班沒有晉級的決賽」筆數（表格最後註明） */
  hiddenFinals?: number;
  refereeName?: string | null;
}) {
  const venues = useProject((s) => s.venues);
  const audiences = audiencesOf(useProject((s) => s.settings));
  const show = useVisibility();

  return (
    <div className="text-slate-900">
      <header className="mb-5 border-b-4 border-slate-900 pb-3 text-center">
        <h1 className="text-[26px] font-black tracking-wide">{title}</h1>
        {subtitle && <p className="mt-1 text-base font-bold text-slate-600">{subtitle}</p>}
      </header>
      <div className="space-y-5">
        {groups.map(({ day, events }) => (
          <section key={day.id} className="break-inside-avoid">
            <h2 className="mb-1.5 flex items-baseline gap-2 border-b-2 border-slate-300 pb-1">
              <span className="text-xl font-black">{day.label}</span>
              {day.category && <span className="text-sm font-bold text-slate-500">{day.category}</span>}
            </h2>
            <table className="w-full border-collapse text-[15px]">
              <tbody>
                {events.map((ev) => {
                  const audience = show.audience && hasAudience(ev) ? formatAudiences(ev.audienceIds, audiences) : '';
                  const place = show.venues ? venueText(venueNames(ev, venues)) : '';
                  const hasCheckIn = show.checkIn && checkInStart(ev) < ev.startMin;
                  const checkIn = hasCheckIn ? `檢錄 ${minToTime(checkInStart(ev))}` : '';
                  const checkInPlace = hasCheckIn ? checkInPlaceOf(ev, venues) : '';
                  return (
                    <tr key={ev.id} className="break-inside-avoid border-b border-slate-200 align-top">
                      <td className="w-[7.5em] py-1.5 pr-2 font-mono font-bold tabular-nums whitespace-nowrap">
                        {formatRange(ev.startMin, ev.endMin)}
                      </td>
                      <td className="py-1.5 pr-2 font-bold">
                        {ev.title || '未命名賽程'}
                        {audience && <span className="ml-1.5 text-[13px] font-semibold text-slate-500">（{audience}）</span>}
                        {refereeName && (
                          <span className="block text-[13px] font-bold text-slate-700" data-testid="simple-referee-duty">
                            職務：{refereeDuties(ev, refereeName).join('、')}
                          </span>
                        )}
                        <EventRosterList event={ev} entries={rosterEntries} classCode={classCode} variant="paper" />
                      </td>
                      {show.venues && <td className="w-[9em] py-1.5 pr-2 text-[13px] text-slate-700">{place}</td>}
                      {show.checkIn && (
                        <td className="w-[8em] py-1.5 text-right text-[13px] text-slate-700" data-testid="simple-checkin">
                          <span className="whitespace-nowrap">{checkIn}</span>
                          {checkInPlace && <span className="block text-[12px] leading-snug break-words">{checkInPlace}</span>}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      {hiddenFinals > 0 && (
        <p className="mt-3 text-[12px] text-slate-500" data-testid="simple-hidden-finals">
          已隱藏 {hiddenFinals} 個本班沒有晉級的決賽
        </p>
      )}
    </div>
  );
}
