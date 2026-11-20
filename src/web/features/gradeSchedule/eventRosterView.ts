// 每個賽程項目下面列本班選手：判斷要列誰、怎麼寫（EventRosterList 與匯出共用）
import { BIG_RELAY, drawId } from '@shared/draw';
import { entriesForEvent, eventRosterMatch } from '@shared/eventRoster';
import { classFinalAdvance, type FinalAdvanceGroup } from '@shared/finalAdvance';
import type { RosterEntry } from '@shared/roster';
import type { ScheduleEvent } from '@shared/types';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';

/** 這筆賽程、這一班的選手；不列名單的活動或沒選班級時回傳 null */
export function useEventRoster(event: ScheduleEvent, entries: RosterEntry[], classCode: string | null) {
  const events = useProject((s) => s.events);
  if (!classCode) return null;
  const match = eventRosterMatch(event, events);
  if (!match) return null;
  return { match, list: entriesForEvent(entries, match, classCode) };
}

/**
 * 要等預賽成績的決賽：本班晉級決賽的選手與決賽道次（只用已公布的資料，見 shared/finalAdvance.ts）。
 * 不是這種決賽、或沒選班級時回傳 null。
 */
export function useFinalAdvance(event: ScheduleEvent, entries: RosterEntry[], classCode: string | null): FinalAdvanceGroup[] | null {
  const events = useProject((s) => s.events);
  const units = useResults((s) => s.units);
  const finalLanes = useResults((s) => s.finalLanes);
  const drawCodes = useDraws((s) => s.codes);
  if (!classCode) return null;
  const match = eventRosterMatch(event, events);
  if (!match?.waitsForHeats) return null;
  return classFinalAdvance({ match, classCode, entries, events, units, finalLanes, drawCodes });
}

/** 晉級者怎麼顯示：個人 = 座號 + 姓名；接力 = 本班接力隊 */
export const advancerText = (a: { team: boolean; entry: RosterEntry | null }) => (a.team ? '本班接力隊' : a.entry ? personText(a.entry) : '（名單已變更）');

/**
 * 大隊接力（全班參加，沒有個人名單）：本班抽到的格子 id；
 * 不是大隊接力、或是要等預賽成績的決賽時回傳 null。
 */
export function useBigRelayDrawId(event: ScheduleEvent, classCode: string | null): string | null {
  const events = useProject((s) => s.events);
  const title = event.title || '';
  if (!classCode || !title.includes(BIG_RELAY) || /親師|趣味/.test(title)) return null;
  const waits = /決賽/.test(title) && events.some((o) => o.id !== event.id && (o.title || '').includes(BIG_RELAY) && /預賽/.test(o.title || ''));
  return waits ? null : drawId(classCode, BIG_RELAY, '全', 1);
}

/** 名額：1、2…；接力的候補標「候補」（表單的選手 1～4 不一定是棒次，所以不寫第幾棒） */
export const slotText = (e: RosterEntry) => (e.reserve ? `候補${e.slot - 4}` : `${e.slot}`);

/** 選手怎麼顯示：座號 + 姓名（姓名不顯示時只留座號） */
export const personText = (e: RosterEntry) => [e.seat ? `${e.seat}號` : '', e.name].filter(Boolean).join(' ') || '（未填）';
