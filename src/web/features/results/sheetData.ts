// 競賽表格（成績記錄表、檢錄名單、頒獎名單、各班參賽名單）需要的資料：從各個 store 收集成 SheetInput。
import { useEffect, useMemo } from 'react';
import { awardPlacesOf, awardSlotsOf, bigRelayOf, relayBibsOf, fieldRuleTextsOf, meetNameOf, scoringRulesOf } from '@shared/competition';
import { lanesOf } from '@shared/draw';
import { withPublicFinalLanes } from '@shared/finalAdvance';
import { meetRecordsOf, recordNearOf } from '@shared/meetRecords';
import type { SheetInput } from '@shared/sheets';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { usePrepSession } from '../../stores/prep';
import { staffAuth, useRecordSession, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { useClassesByGrade, useUnitDefs } from './resultData';

export function useSheetInput(): SheetInput {
  const defs = useUnitDefs();
  const savedUnits = useResults((s) => s.units);
  const finalLanes = useResults((s) => s.finalLanes);
  // 看不到草稿的人：公開的決賽道次補進來（司令台道次介紹、賽程細節的組別道次）
  const units = useMemo(() => withPublicFinalLanes(savedUnits, finalLanes), [savedUnits, finalLanes]);
  const entries = useRoster((s) => s.entries);
  const drawCodes = useDraws((s) => s.codes);
  const classesByGrade = useClassesByGrade();
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const venues = useProject((s) => s.venues);
  const settings = useProject((s) => s.settings);
  return useMemo(
    () => ({
      defs,
      units,
      entries,
      drawCodes,
      classesByGrade,
      events,
      days,
      venues,
      rules: scoringRulesOf(settings),
      awardPlaces: awardPlacesOf(settings),
      awardSlots: awardSlotsOf(settings),
      bigRelay: bigRelayOf(settings),
      relayBibs: relayBibsOf(settings),
      meetName: meetNameOf(settings),
      fieldRuleTexts: fieldRuleTextsOf(settings),
      lanes: lanesOf(settings),
      meetRecords: meetRecordsOf(settings),
      recordNear: recordNearOf(settings),
    }),
    [defs, units, entries, drawCodes, classesByGrade, events, days, venues, settings],
  );
}

/** 管理者、各組打開競賽表格時讀名單、抽籤、成績（已讀過的不重讀；成績每次打開都重讀，拿到最新的公布狀態） */
export function useLoadCompetitionData(active: boolean) {
  // 登入狀態（管理者、各組、記錄組）變了也重新跑：名單是沒登入時讀的（遮名），登入後要換成全名
  const admin = useSession((s) => s.sync.adminVerified);
  const prep = usePrepSession((s) => s.verified);
  const record = useRecordSession((s) => s.verified);
  useEffect(() => {
    if (!active) return;
    const auth = staffAuth();
    const staff = !!(auth.admin || auth.prep || auth.record);
    const r = useRoster.getState();
    // 工作人員用的表格一律印全名（使用者 12/4）：讀過的是遮名版就重讀
    if (!r.loaded || (staff && rosterMasked(r.entries))) void r.load(auth);
    if (!useDraws.getState().loaded) void useDraws.getState().load();
    if (auth.admin || auth.prep || auth.record) void useResults.getState().load(auth);
  }, [active, admin, prep, record]);
}

/** 名單是伺服器遮過的（王○明，或不顯示＝空白）：真的姓名不會有 ○ */
export const rosterMasked = (entries: readonly { name: string }[]) => entries.some((e) => e.name === '' || e.name.includes('○'));

/** 讀取中（名單、成績還沒讀到） */
export function useCompetitionLoading(): boolean {
  const roster = useRoster((s) => !s.loaded);
  const results = useResults((s) => !s.loaded);
  return roster || results;
}
