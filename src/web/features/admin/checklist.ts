// 後台「賽前準備」的自動檢查邏輯（純函式；分成階段在 prep.ts，畫面在 PrepPage.tsx）。
// 運動會前管理者一眼看到還有哪些事沒做好：每一項回傳狀態（完成／待處理＋數量／讀取中／不適用）、
// 白話說明、細節清單，以及要到哪一頁處理。
// 只檢查現有資料判斷得出來的事；判斷不了的不列（例如每位選手最多報幾項：目前沒有這條規則的資料）。
import { awardSlotsOf, bigRelayOf, classCountsOf, classesOfGrade, GRADES, meetNameOf, scoringRulesOf } from '@shared/competition';
import { BIG_RELAY, bigRelayGrades, checkDraws, drawBlocks, drawId, lanesOf } from '@shared/draw';
import { itemsInTitle } from '@shared/eventRoster';
import { dayDateOf, startOfDay } from '@shared/meetDate';
import { resultUnits, rowFilled } from '@shared/results';
import type { ResultUnit } from '@shared/resultTypes';
import type { PrepCheckId } from '@shared/prepTodos';
import type { RosterEntry } from '@shared/roster';
import { awardCeremonies, awardSlotResolver } from '@shared/sheets';
import { formatRange } from '@shared/time';
import type { Day, IntegrityIssue, ProjectSettings, ScheduleEvent, Venue } from '@shared/types';
import { adminPath } from './sections';

/** ok = 完成；todo = 待處理；loading = 資料還在讀（或讀不到）；skip = 不適用；hidden = 只有管理者看得到（紀錄組打開時） */
export type CheckState = 'ok' | 'todo' | 'loading' | 'skip' | 'hidden';

export interface CheckItem {
  id: CheckId;
  /** 項目名稱，例「每個賽程都有裁判」 */
  label: string;
  state: CheckState;
  /** 待處理的數量（沒辦法數的 = null） */
  count: number | null;
  /** 一句話說明目前狀況 */
  summary: string;
  /** 待處理的細節（例：哪幾班、哪幾個賽程） */
  details: string[];
  /** 點了要去哪一頁處理 */
  to: string;
  /** 連結的文字，例「到選手名單」 */
  linkLabel: string;
}

/** 自動檢查的項目（清單在 shared/prepTodos.ts：專案設定 prepCheckGroups 也要檢查） */
export type CheckId = PrepCheckId;

/** 每一項的名稱（畫面上的標題；「自動檢查歸哪一組」也用這些） */
export const CHECK_LABELS: Readonly<Record<CheckId, string>> = {
  meetName: '活動名稱已填',
  classCounts: '各年級班級數已設定',
  dayDates: '每個比賽日都有日期',
  eventVenues: '每個賽程都有場地',
  dbIntegrity: '雲端資料完整',
  venueConflicts: '同一場地時間不重疊',
  referees: '比賽項目都有裁判',
  roster: '各班選手名單已匯入',
  draws: '抽籤分組已完成',
  bigRelay: '大隊接力顏色、人數已填',
  recordPassword: '紀錄組密碼已設定',
  scoring: '積分規則已設定',
  awardSlots: '每個決賽項目都有頒獎梯次',
  namedVersion: '已存成正式版本（定稿）',
  testResults: '測試用的成績已清除',
};

export interface SnapshotLike {
  createdAt: number;
  /** 版本名稱；null / 沒有 = 自動存檔 */
  name?: string | null;
}

export interface ChecklistInput {
  now: Date;
  /** 練習場（練習場的成績不用清） */
  practice: boolean;
  venues: Venue[];
  days: Day[];
  events: ScheduleEvent[];
  settings: ProjectSettings | undefined;
  /** 選手名單；null = 還沒讀到 */
  roster: RosterEntry[] | null;
  /** 抽籤結果；null = 還沒讀到 */
  drawCodes: Record<string, string> | null;
  /** 成績（管理者讀到的全部單位）；null = 還沒讀到 */
  results: Record<string, ResultUnit> | null;
  /** 紀錄組密碼是否已設定；null = 還沒讀到 */
  recordPasswordSet: boolean | null;
  /** 版本紀錄；null = 還沒讀到 */
  snapshots: SnapshotLike[] | null;
  /** 資料庫檢查出的問題（賽程指到已刪除的比賽日、場地）；null = 還沒讀到或讀不到 */
  integrityIssues: IntegrityIssue[] | null;
  /** 誰在看：紀錄組、各組讀不到版本紀錄、雲端資料檢查（只有管理者能讀）；各組也讀不到紀錄組密碼狀態、還沒公布的成績。這些項目顯示「只有管理者看得到」。沒填 = 管理者 */
  viewer?: 'admin' | 'recorder' | 'group';
}

/** 前台（賽程編輯）的網址：比賽日、賽程在前台編輯 */
export const SCHEDULE_PATH = '/';
/** 前台設定（手機「設定」分頁；電腦版右上角「設定」） */
export const FRONT_SETTINGS_PATH = '/settings';

const gradeLabel = (n: number) => GRADES.find((g) => g.n === n)?.label ?? `${n}年級`;

/** checkDraws 的「有報名，還沒填」 */
const MISSING_DRAW = '有報名，還沒填';

/** 細節最多列幾行（其他的用「…還有 N 項」） */
export const MAX_DETAILS = 8;

function item(
  id: CheckId,
  label: string,
  to: string,
  linkLabel: string,
  state: CheckState,
  summary: string,
  details: string[] = [],
  count: number | null = state === 'todo' ? details.length || null : null,
): CheckItem {
  return { id, label, state, count, summary, details, to, linkLabel };
}

const loadingItem = (id: CheckId, label: string, to: string, linkLabel: string) => item(id, label, to, linkLabel, 'loading', '讀取中…');
/** 紀錄組讀不到的項目顯示的說明 */
export const HIDDEN_SUMMARY = '只有管理者看得到';
const hiddenItem = (id: CheckId, label: string, to: string, linkLabel: string) => item(id, label, to, linkLabel, 'hidden', HIDDEN_SUMMARY);

// ---- 賽程 ----

/** 比賽項目的賽程（要有裁判）：標題有競賽項目或大隊接力；頒獎、典禮、預演不算 */
export function isCompetitionEvent(ev: ScheduleEvent): boolean {
  const t = ev.title || '';
  if (/頒獎|典禮|開幕|閉幕|預演/.test(t)) return false;
  return itemsInTitle(t).length > 0 || t.includes(BIG_RELAY);
}

const hasReferee = (ev: ScheduleEvent) => (ev.referees ?? []).some((r) => typeof r?.name === 'string' && r.name.trim() !== '');

function eventText(ev: ScheduleEvent, days: Day[]): string {
  const day = days.find((d) => d.id === ev.dateId);
  return `${day ? `${day.label} ` : ''}${formatRange(ev.startMin, ev.endMin)} ${ev.title || '（沒有標題）'}`;
}

/** 依比賽日順序、時間排序 */
function sortEvents(events: ScheduleEvent[], days: Day[]): ScheduleEvent[] {
  const order = new Map(days.map((d, i) => [d.id, i]));
  return [...events].sort((a, b) => (order.get(a.dateId) ?? 999) - (order.get(b.dateId) ?? 999) || a.startMin - b.startMin);
}

/** 同一天、同一個場地、時間重疊的兩個賽程（一對只列一次） */
export function venueConflicts(events: ScheduleEvent[], venues: Venue[]): { a: ScheduleEvent; b: ScheduleEvent; venue: Venue }[] {
  const out: { a: ScheduleEvent; b: ScheduleEvent; venue: Venue }[] = [];
  for (let i = 0; i < events.length; i++) {
    for (let j = i + 1; j < events.length; j++) {
      const a = events[i];
      const b = events[j];
      if (a.dateId !== b.dateId) continue;
      if (!(a.startMin < b.endMin && b.startMin < a.endMin)) continue;
      const shared = (a.venueIds ?? []).find((v) => (b.venueIds ?? []).includes(v));
      const venue = shared ? venues.find((v) => v.id === shared) : undefined;
      if (venue) out.push(a.startMin <= b.startMin ? { a, b, venue } : { a: b, b: a, venue });
    }
  }
  return out;
}

// ---- 檢查清單 ----

export function buildChecklist(input: ChecklistInput): CheckItem[] {
  const { now, venues, days, events, settings } = input;
  const out: CheckItem[] = [];
  const sorted = sortEvents(events, days);
  const venueIds = new Set(venues.map((v) => v.id));
  const dayIds = new Set(days.map((d) => d.id));
  const settingsPath = adminPath('settings');
  const notAdmin = input.viewer === 'recorder' || input.viewer === 'group';
  const group = input.viewer === 'group';

  // 活動名稱
  {
    const name = meetNameOf(settings);
    out.push(
      name
        ? item('meetName', CHECK_LABELS.meetName, settingsPath, '到設定', 'ok', `「${name}」`)
        : item('meetName', CHECK_LABELS.meetName, settingsPath, '到設定', 'todo', '還沒填活動名稱（網站標題、所有表格抬頭會用到）', [], 1),
    );
  }

  // 班級數
  const counts = classCountsOf(settings);
  const missingGrades = GRADES.filter((g) => !counts[g.n]);
  {
    const label = CHECK_LABELS.classCounts;
    const to = adminPath('classes');
    if (missingGrades.length === GRADES.length) out.push(item('classCounts', label, to, '到班級', 'todo', '還沒設定班級數', [], 1));
    else if (missingGrades.length)
      out.push(item('classCounts', label, to, '到班級', 'todo', `${missingGrades.map((g) => g.label).join('、')} 還沒設定班數`, [], missingGrades.length));
    else out.push(item('classCounts', label, to, '到班級', 'ok', `共 ${GRADES.reduce((s, g) => s + counts[g.n], 0)} 班`));
  }

  // 比賽日日期
  {
    const label = CHECK_LABELS.dayDates;
    if (days.length === 0) out.push(item('dayDates', label, SCHEDULE_PATH, '到賽程', 'todo', '還沒有比賽日', [], 1));
    else {
      const bad = days.filter((d) => !dayDateOf(d, now));
      out.push(
        bad.length
          ? item('dayDates', label, SCHEDULE_PATH, '到賽程', 'todo', '這些比賽日看不出日期（名稱請寫成例如「12/14 (一)」）', bad.map((d) => d.label || d.id))
          : item('dayDates', label, SCHEDULE_PATH, '到賽程', 'ok', `${days.length} 個比賽日`),
      );
    }
  }

  // 賽程場地（含指到已刪除的比賽日、場地：和 D1 的 v_integrity_issues 相同）
  {
    const label = CHECK_LABELS.eventVenues;
    const details: string[] = [];
    for (const ev of sorted) {
      const valid = (ev.venueIds ?? []).filter((v) => venueIds.has(v));
      if (!dayIds.has(ev.dateId)) details.push(`${eventText(ev, days)}：比賽日已刪除`);
      else if ((ev.venueIds ?? []).length === 0) details.push(`${eventText(ev, days)}：沒有場地`);
      else if (valid.length < (ev.venueIds ?? []).length) details.push(`${eventText(ev, days)}：場地已刪除`);
    }
    out.push(
      details.length
        ? item('eventVenues', label, SCHEDULE_PATH, '到賽程', 'todo', `${details.length} 個賽程的場地或比賽日要補`, details)
        : item('eventVenues', label, SCHEDULE_PATH, '到賽程', events.length ? 'ok' : 'skip', events.length ? `${events.length} 個賽程` : '還沒有賽程'),
    );
  }

  // 資料庫的檢查（D1 的 v_integrity_issues）：雲端存的資料是否有賽程指到已刪除的比賽日、場地。
  // 正常不會有（存檔時就會擋下）；有的話代表雲端資料有問題，要到賽程重新選好。
  {
    const label = CHECK_LABELS.dbIntegrity;
    const issues = input.integrityIssues;
    if (notAdmin) out.push(hiddenItem('dbIntegrity', label, SCHEDULE_PATH, '到賽程'));
    else if (!issues) out.push(loadingItem('dbIntegrity', label, SCHEDULE_PATH, '到賽程'));
    else if (!issues.length) out.push(item('dbIntegrity', label, SCHEDULE_PATH, '到賽程', 'ok', '資料完整'));
    else {
      const byKind = (kind: IntegrityIssue['kind']) => new Set(issues.filter((i) => i.kind === kind).map((i) => i.eventId)).size;
      const dayCount = byKind('missing_day');
      const venueCount = byKind('missing_venue');
      const parts = [
        ...(dayCount ? [`有 ${dayCount} 筆賽程指到已刪除的比賽日`] : []),
        ...(venueCount ? [`有 ${venueCount} 筆賽程指到已刪除的場地`] : []),
      ];
      const seen = new Set<string>();
      const details: string[] = [];
      for (const i of issues) {
        const key = `${i.kind}:${i.eventId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const local = events.find((e) => e.id === i.eventId);
        const name = local ? eventText(local, days) : i.eventTitle || '（沒有標題）';
        details.push(`${name}：${i.kind === 'missing_day' ? '比賽日已刪除' : '場地已刪除'}`);
      }
      const count = new Set(issues.map((i) => i.eventId)).size;
      out.push(item('dbIntegrity', label, SCHEDULE_PATH, '到賽程', 'todo', `${parts.join('、')}，請到賽程重新選好`, details, count));
    }
  }

  // 場地時間重疊
  {
    const label = CHECK_LABELS.venueConflicts;
    const pairs = venueConflicts(sorted, venues);
    const details = pairs.map(
      ({ a, b, venue }) =>
        `${days.find((d) => d.id === a.dateId)?.label ?? ''} ${venue.name}：${formatRange(a.startMin, a.endMin)} ${a.title} ↔ ${formatRange(b.startMin, b.endMin)} ${b.title}`.trim(),
    );
    out.push(
      details.length
        ? item('venueConflicts', label, SCHEDULE_PATH, '到賽程', 'todo', `${details.length} 組賽程在同一場地時間重疊`, details)
        : item('venueConflicts', label, SCHEDULE_PATH, '到賽程', events.length ? 'ok' : 'skip', events.length ? '沒有重疊' : '還沒有賽程'),
    );
  }

  // 裁判
  {
    const label = CHECK_LABELS.referees;
    const comp = sorted.filter(isCompetitionEvent);
    const missing = comp.filter((ev) => !hasReferee(ev));
    out.push(
      missing.length
        ? item('referees', label, SCHEDULE_PATH, '到賽程', 'todo', `${missing.length} 個比賽項目還沒填裁判`, missing.map((ev) => eventText(ev, days)))
        : item('referees', label, SCHEDULE_PATH, '到賽程', comp.length ? 'ok' : 'skip', comp.length ? `${comp.length} 個比賽項目都有` : '賽程裡還沒有比賽項目'),
    );
  }

  // 選手名單
  const configured: Record<number, string[]> = {};
  for (const g of GRADES) configured[g.n] = classesOfGrade(settings, g.n);
  const allConfigured = GRADES.flatMap((g) => configured[g.n]);
  {
    const label = CHECK_LABELS.roster;
    const to = adminPath('roster');
    if (!input.roster) out.push(loadingItem('roster', label, to, '到選手名單'));
    else if (allConfigured.length === 0) out.push(item('roster', label, to, '到選手名單', 'todo', '先設定班級數，才知道哪些班還沒交', [], null));
    else {
      const has = new Set(input.roster.map((e) => e.classCode));
      const missing = allConfigured.filter((c) => !has.has(c));
      const details = GRADES.flatMap((g) => {
        const list = configured[g.n].filter((c) => !has.has(c));
        return list.length ? [`${g.label}：${list.join('、')}`] : [];
      });
      out.push(
        missing.length
          ? item('roster', label, to, '到選手名單', 'todo', `${missing.length} 班還沒交名單`, details, missing.length)
          : item('roster', label, to, '到選手名單', 'ok', `${allConfigured.length} 班都交了`),
      );
    }
  }

  // 各年級的班級：班級設定 ＋ 名單裡有的班（和後台抽籤、成績登錄相同）
  const classesByGrade: Record<number, string[]> = {};
  for (const g of GRADES)
    classesByGrade[g.n] = [...new Set([...configured[g.n], ...(input.roster ?? []).filter((e) => e.grade === g.n).map((e) => e.classCode)])].sort();

  // 抽籤分組
  {
    const label = CHECK_LABELS.draws;
    const to = adminPath('draw');
    if (!input.roster || !input.drawCodes) out.push(loadingItem('draws', label, to, '到抽籤分組'));
    else {
      const lanes = lanesOf(settings);
      const details: string[] = [];
      let count = 0;
      let blocksTotal = 0;
      for (const g of GRADES) {
        const classes = classesByGrade[g.n];
        if (!classes.length) continue;
        const blocks = drawBlocks(g.n, classes, input.roster, events);
        blocksTotal += blocks.length;
        // 整個年級一起檢查（同一項目兩塊之間的「同一組同一道」才看得出來），再依每一塊列出
        const { issues } = checkDraws(blocks, input.drawCodes, lanes, input.roster);
        for (const b of blocks) {
          const cells = b.classes.map((c) => issues[drawId(c, b.item, b.gender, b.slot)]).filter(Boolean);
          const missing = cells.filter((i) => i.message === MISSING_DRAW).length;
          const errors = cells.filter((i) => i.level === 'error').length;
          if (missing) details.push(`${b.label}：${missing} 班還沒填`);
          if (errors) details.push(`${b.label}：${errors} 格有錯（看不懂、道次超過或同一組同一道）`);
          count += missing + errors;
        }
      }
      if (blocksTotal === 0) out.push(item('draws', label, to, '到抽籤分組', 'skip', '沒有要抽籤的項目'));
      else
        out.push(
          count
            ? item('draws', label, to, '到抽籤分組', 'todo', `${count} 格還沒填或有錯`, details, count)
            : item('draws', label, to, '到抽籤分組', 'ok', '有報名的格子都填好了'),
        );
    }
  }

  // 大隊接力顏色、人數
  {
    const label = CHECK_LABELS.bigRelay;
    const to = adminPath('draw');
    if (!input.roster) out.push(loadingItem('bigRelay', label, to, '到抽籤分組'));
    else {
      const grades = bigRelayGrades(events).filter((g) => classesByGrade[g]?.length);
      const relay = bigRelayOf(settings);
      const details: string[] = [];
      let count = 0;
      for (const g of grades) {
        const r = relay[g];
        if (!r || r.count === null) {
          details.push(`${gradeLabel(g)}：每班人數還沒填`);
          count++;
        }
        const missing = classesByGrade[g].filter((c) => !r?.colors[c]?.baton || !r?.colors[c]?.bib);
        if (missing.length) {
          details.push(`${gradeLabel(g)}：${missing.join('、')} 棒子或號碼衣顏色還沒填`);
          count += missing.length;
        }
      }
      if (!grades.length) out.push(item('bigRelay', label, to, '到抽籤分組', 'skip', '賽程裡沒有大隊接力'));
      else
        out.push(
          count
            ? item('bigRelay', label, to, '到抽籤分組', 'todo', `${count} 處還沒填`, details, count)
            : item('bigRelay', label, to, '到抽籤分組', 'ok', `${grades.map(gradeLabel).join('、')}都填好了`),
        );
    }
  }

  // 紀錄組密碼
  {
    const label = CHECK_LABELS.recordPassword;
    if (group) out.push(hiddenItem('recordPassword', label, settingsPath, '到設定'));
    else if (input.recordPasswordSet === null) out.push(loadingItem('recordPassword', label, settingsPath, '到設定'));
    else
      out.push(
        input.recordPasswordSet
          ? item('recordPassword', label, settingsPath, '到設定', 'ok', '紀錄組可以登錄成績')
          : item('recordPassword', label, settingsPath, '到設定', 'todo', '還沒設定，紀錄組老師沒辦法登錄成績', [], 1),
      );
  }

  // 積分規則
  {
    const label = CHECK_LABELS.scoring;
    const rules = scoringRulesOf(settings);
    const details: string[] = [];
    if (rules.length === 0) details.push('沒有任何積分規則');
    for (const r of rules) if (r.points.length === 0) details.push(`「${r.label}」沒有填分數`);
    if (rules.length && !rules.some((r) => r.id === 'individual6')) details.push('找不到「個人項目（取前六名）」規則：個人項目會改用第一條規則計分');
    if (rules.length && !rules.some((r) => r.id === 'team4')) details.push('找不到「團體項目（取前四名）」規則：接力會改用第一條規則計分');
    const ids = new Set(rules.map((r) => r.id));
    const orphan = Object.values(input.results ?? {}).filter((u) => u.ruleId && !ids.has(u.ruleId));
    if (orphan.length) details.push(`${orphan.length} 個項目指定的規則已經刪掉了`);
    const custom = Array.isArray(settings?.scoringRules);
    out.push(
      details.length
        ? item('scoring', label, settingsPath, '到設定', 'todo', '積分規則要確認', details)
        : item('scoring', label, settingsPath, '到設定', 'ok', custom ? `${rules.length} 條規則` : '使用學校預設的積分辦法'),
    );
  }

  // 頒獎梯次
  {
    const label = CHECK_LABELS.awardSlots;
    const to = adminPath('awards');
    if (!input.roster) out.push(loadingItem('awardSlots', label, to, '到成績公布・頒獎'));
    else {
      const finals = resultUnits(input.roster, events, classesByGrade).filter((d) => d.round === 'final');
      const ceremonies = awardCeremonies({ events, days, venues });
      if (!finals.length) out.push(item('awardSlots', label, to, '到成績公布・頒獎', 'skip', '還沒有決賽項目（先匯入名單）'));
      else if (!ceremonies.length)
        out.push(item('awardSlots', label, to, '到成績公布・頒獎', 'todo', '賽程裡還沒有標題含「頒獎」的賽程', [], 1));
      else {
        const slotOf = awardSlotResolver({ events, days, awardSlots: awardSlotsOf(settings) });
        // 管理者自己選「其他」的算已處理
        const missing = finals.filter((d) => {
          const s = slotOf(d);
          return s.eventId === null && !s.manual;
        });
        out.push(
          missing.length
            ? item('awardSlots', label, to, '到成績公布・頒獎', 'todo', `${missing.length} 個項目沒有對到頒獎梯次（會放在「其他」）`, missing.map((d) => d.label))
            : item('awardSlots', label, to, '到成績公布・頒獎', 'ok', `${finals.length} 個項目都有`),
        );
      }
    }
  }

  // 命名版本（定稿）
  {
    const label = CHECK_LABELS.namedVersion;
    if (notAdmin) out.push(hiddenItem('namedVersion', label, FRONT_SETTINGS_PATH, '到設定的版本紀錄'));
    else if (!input.snapshots) out.push(loadingItem('namedVersion', label, FRONT_SETTINGS_PATH, '到設定的版本紀錄'));
    else {
      const named = input.snapshots.filter((s) => s.name).sort((a, b) => b.createdAt - a.createdAt);
      const last = named[0];
      if (!last)
        out.push(
          item('namedVersion', label, FRONT_SETTINGS_PATH, '到設定的版本紀錄', 'todo', '賽前請在「版本紀錄」按「存成正式版本」存一份定稿，出問題可以還原', [], 1),
        );
      else {
        const later = input.snapshots.filter((s) => s.createdAt > last.createdAt).length;
        out.push(
          item(
            'namedVersion',
            label,
            FRONT_SETTINGS_PATH,
            '到設定的版本紀錄',
            'ok',
            `最近一份：「${last.name}」（${shortTime(last.createdAt)}）${later ? `，之後又改過 ${later} 次` : ''}`,
          ),
        );
      }
    }
  }

  // 測試成績已清除
  {
    const label = CHECK_LABELS.testResults;
    const started = days.map((d) => dayDateOf(d, now)).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];
    if (input.practice) out.push(item('testResults', label, settingsPath, '到設定', 'skip', '這裡是練習場，成績不用清'));
    else if (started && started.getTime() <= startOfDay(now).getTime())
      out.push(item('testResults', label, settingsPath, '到設定', 'skip', '比賽日已經開始，現在的成績是正式的'));
    else if (group) out.push(hiddenItem('testResults', label, settingsPath, '到設定'));
    else if (!input.results) out.push(loadingItem('testResults', label, settingsPath, '到設定'));
    else {
      const units = Object.values(input.results);
      const withData = units.filter((u) => u.rows.some(rowFilled) || u.photos.length > 0 || u.status === 'published');
      const published = units.filter((u) => u.status === 'published').length;
      const photos = units.reduce((s, u) => s + u.photos.length, 0);
      const details = [
        `${withData.length} 個項目有成績或照片`,
        ...(published ? [`${published} 個項目已公布`] : []),
        ...(photos ? [`${photos} 張成績單照片`] : []),
      ];
      out.push(
        withData.length
          ? item(
              'testResults',
              label,
              settingsPath,
              '到設定',
              'todo',
              '正式比賽前不應該有成績：請到設定最下面「清除全部成績」（想練習請用練習場）',
              details,
              withData.length,
            )
          : item('testResults', label, settingsPath, '到設定', 'ok', '目前沒有成績'),
      );
    }
  }

  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
function shortTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 待處理的項目數（讀取中、不適用、只有管理者看得到的不算） */
export const todoCount = (items: CheckItem[]) => items.filter((i) => i.state === 'todo').length;
