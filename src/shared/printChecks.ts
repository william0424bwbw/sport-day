// 列印前檢查（2026-12-02 使用者要求：要印的時候不用再問人，系統先說哪裡會印出空白或少東西）。
// 自訂匯出的成績記錄表、檢錄名單共用：看勾選的比賽單位，找出
//   還不能印的決賽、沒有對到賽程（日期時間空白）、還沒抽籤的選手、大隊接力／對列接力顏色沒填、沒有選手。
// 只提醒，不擋列印。設計見 docs/results.md「列印前檢查」。
import { BIG_RELAY, CLASS_RELAY } from './draw';
import { RELAY_ITEM } from './roster';
import type { RecordSheet, SheetInput } from './sheets';

/** 去哪裡改：抽籤分組（含大隊接力、對列接力顏色）、成績登錄 */
export type PrintFix = { to: 'draw'; grade: number } | { to: 'record'; unitId: string } | null;

export interface PrintCheck {
  key: string;
  level: 'error' | 'warn';
  /** 一年級 對列接力：顏色還沒填 */
  title: string;
  /** 3 班空白：105、106、107（印出來要現場寫） */
  detail: string;
  fix: PrintFix;
}

export interface PrintCheckResult {
  issues: PrintCheck[];
  /** 沒有問題的項目數 */
  ok: number;
}

/** 要抽組別道次的項目（對列接力不抽籤、田賽不分道） */
const DRAW_ITEMS = new Set<string>(['60M', '100M', RELAY_ITEM, BIG_RELAY]);

/** 列太長時只列前幾個 */
const listText = (list: string[], max = 6) => (list.length > max ? `${list.slice(0, max).join('、')}…等 ${list.length} 個` : list.join('、'));

/** 檢查要印的比賽單位（RecordSheet 用空白版即可） */
export function printChecks(sheets: RecordSheet[], input: Pick<SheetInput, 'classesByGrade' | 'bigRelay'>): PrintCheckResult {
  const issues: PrintCheck[] = [];
  let ok = 0;
  for (const s of sheets) {
    const before = issues.length;
    const add = (level: PrintCheck['level'], what: string, detail: string, fix: PrintFix) =>
      issues.push({ key: `${s.unitId}-${what}`, level, title: `${s.label}：${what}`, detail, fix });

    if (s.blocked) {
      add('warn', '決賽還不能印', `${s.blocked.reason}；預賽公布、排好決賽道次後才印得出來`, { to: 'record', unitId: s.unitId });
      continue;
    }
    if (!s.event) add('warn', '沒有對到賽程', '日期、時間、場地會空白（賽程標題要寫年級和項目，例如「一年級 對列接力」）', null);

    const rows = s.groups.flatMap((g) => g.rows).filter((r) => r.classCode);
    if (rows.length === 0 && !s.note) add('warn', '沒有選手', '名單上沒有人報這個項目，印出來是空白表', null);

    // 還沒抽籤：徑賽要分道的項目，有選手但沒有道次（有預賽的決賽另外看 blocked）
    const withHeat = s.blocks.some((b) => b.withHeatMark);
    if (s.kind === 'track' && DRAW_ITEMS.has(s.item) && !withHeat) {
      const noLane = rows.filter((r) => !r.no);
      if (noLane.length) {
        const who = noLane.map((r) => (r.name ? `${r.classCode} ${r.name}` : r.classCode));
        add('warn', `${noLane.length} ${s.team ? '隊' : '位'}還沒抽籤`, `${listText(who)}：道次會空白`, { to: 'draw', grade: s.grade });
      }
    }

    // 大隊接力、對列接力：各班顏色
    if (s.item === BIG_RELAY || s.item === CLASS_RELAY) {
      const classes = input.classesByGrade[s.grade] ?? [];
      if (classes.length === 0) add('error', '沒有班級', '到設定填這個年級有幾班', null);
      const colors = input.bigRelay?.[s.grade]?.colors ?? {};
      // 大隊接力可以只用棒子或只用號碼衣的顏色：這個年級有人填的那一種才要每班都填；都沒人填 = 全部空白
      const kinds = s.item === CLASS_RELAY ? (['baton'] as const) : (['baton', 'bib'] as const).filter((k) => classes.some((c) => colors[c]?.[k]));
      const missing = classes.filter((c) => kinds.length === 0 || kinds.some((k) => !colors[c]?.[k]));
      if (missing.length) {
        const all = missing.length === classes.length;
        add('warn', '顏色還沒填', `${all ? `${classes.length} 班都空白` : `${missing.length} 班空白：${listText(missing)}`}，印出來要現場寫`, {
          to: 'draw',
          grade: s.grade,
        });
      }
    }
    if (issues.length === before) ok++;
  }
  return { issues, ok };
}
