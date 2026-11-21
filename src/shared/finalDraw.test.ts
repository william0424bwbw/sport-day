// 決賽抽籤、公布道次前的檢查
import { describe, expect, it } from 'vitest';
import { drawFinalLanes, finalDrawBlocked, finalDrawShow, finalLaneIssues, finalLanesPublic, finalLaneText } from './finalDraw';
import type { ResultRow } from './resultTypes';

const row = (key: string, extra: Partial<ResultRow> = {}): ResultRow => ({
  key,
  classCode: key.slice(0, 3),
  heat: null,
  lane: null,
  mark: '',
  status: '',
  place: null,
  ...extra,
});

/** 固定的亂數（每次測試結果一樣） */
const seeded = (start = 1) => {
  let seed = start;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
};

const finalists = (n: number) => Array.from({ length: n }, (_, i) => row(`60${(i % 9) + 1}-60M-男-${Math.floor(i / 9) + 1}`));

describe('drawFinalLanes', () => {
  it('人數不超過道數：一組，不寫組，道次不重複、都在 1～道數', () => {
    const out = drawFinalLanes(finalists(5), 6, seeded());
    expect(out).toHaveLength(5);
    expect(out.every((r) => r.heat === null)).toBe(true);
    const lanes = out.map((r) => r.lane!);
    expect(new Set(lanes).size).toBe(5);
    expect(lanes.every((l) => l >= 1 && l <= 6)).toBe(true);
    // 每個人都還在（不多不少）
    expect(out.map((r) => r.key).sort()).toEqual(finalists(5).map((r) => r.key).sort());
    // 依道次排序
    expect(lanes).toEqual([...lanes].sort((a, b) => a - b));
  });

  it('人數超過道數：分多組、平均分（前面的組多一人），組＋道不重複', () => {
    const out = drawFinalLanes(finalists(7), 5, seeded(7));
    const heats = out.map((r) => r.heat);
    expect(heats.filter((h) => h === 1)).toHaveLength(4);
    expect(heats.filter((h) => h === 2)).toHaveLength(3);
    expect(new Set(out.map((r) => `${r.heat}-${r.lane}`)).size).toBe(7);
    expect(out.every((r) => r.lane! >= 1 && r.lane! <= 5)).toBe(true);
    expect(finalLaneIssues(out)).toEqual({ missing: [], duplicate: [] });
  });

  it('不同的亂數會抽出不同的結果（重抽）；成績等其他欄位不動', () => {
    const rows = finalists(6).map((r) => ({ ...r, classCode: r.key.slice(0, 3) }));
    const a = drawFinalLanes(rows, 6, seeded(1)).map((r) => `${r.key}@${r.lane}`);
    const b = drawFinalLanes(rows, 6, seeded(99)).map((r) => `${r.key}@${r.lane}`);
    expect(a).not.toEqual(b);
    const out = drawFinalLanes(rows, 6, seeded(1));
    expect(out.every((r) => r.mark === '' && r.status === '' && r.place === null)).toBe(true);
  });

  it('道數設定不合理時當作至少 1 道', () => {
    const out = drawFinalLanes(finalists(2), 0, seeded());
    expect(out.map((r) => [r.heat, r.lane]).sort()).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });
});

describe('finalDrawBlocked', () => {
  it('可以抽：草稿、還沒有成績', () => {
    expect(finalDrawBlocked(undefined, [row('601-60M-男-1')])).toBeNull();
    expect(finalDrawBlocked({ status: 'draft' }, [row('601-60M-男-1', { heat: 1, lane: 3 })])).toBeNull();
  });
  it('已經有決賽成績、已公布、沒有名單 → 不能抽', () => {
    expect(finalDrawBlocked({ status: 'draft' }, [row('601-60M-男-1', { mark: '8.1' })])).toContain('已經有決賽成績');
    expect(finalDrawBlocked({ status: 'draft' }, [row('601-60M-男-1', { status: 'DNS' })])).toContain('已經有決賽成績');
    expect(finalDrawBlocked({ status: 'published' }, [row('601-60M-男-1')])).toContain('已經公布');
    expect(finalDrawBlocked({ status: 'draft' }, [])).toContain('還沒有決賽名單');
  });
});

describe('finalLaneIssues', () => {
  it('找出沒有道次、同一組同一道的人（沒寫組 = 第 1 組）', () => {
    const rows = [
      row('A', { heat: null, lane: 3 }),
      row('B', { heat: 1, lane: 3 }),
      row('C', { heat: 2, lane: 3 }),
      row('D'),
    ];
    expect(finalLaneIssues(rows)).toEqual({ missing: ['D'], duplicate: ['A', 'B'] });
  });
});

describe('finalLanesPublic', () => {
  it('決賽成績已公布，或按了「公布決賽道次」才公開', () => {
    expect(finalLanesPublic(undefined)).toBe(false);
    expect(finalLanesPublic({ status: 'draft' })).toBe(false);
    expect(finalLanesPublic({ status: 'draft', lanesPublishedAt: null })).toBe(false);
    expect(finalLanesPublic({ status: 'draft', lanesPublishedAt: 123 })).toBe(true);
    expect(finalLanesPublic({ status: 'published', lanesPublishedAt: null })).toBe(true);
  });
});

describe('finalDrawShow（抽籤展示）', () => {
  it('結果先決定好：揭曉順序 = 原本名單順序，組道和存檔的列一致', () => {
    const rows = finalists(7);
    const { rows: drawn, steps } = finalDrawShow(rows, 5, seeded(3));
    expect(steps.map((s) => s.key)).toEqual(rows.map((r) => r.key));
    for (const s of steps) {
      const d = drawn.find((r) => r.key === s.key)!;
      expect([s.heat, s.lane]).toEqual([d.heat, d.lane]);
    }
    // 和直接抽籤同一個亂數 → 同樣的結果（可注入亂數重現）
    expect(drawn).toEqual(drawFinalLanes(rows, 5, seeded(3)));
  });

  it('組道文字', () => {
    expect(finalLaneText(2, 3)).toBe('第2組第3道');
    expect(finalLaneText(null, 4)).toBe('第4道');
    expect(finalLaneText(null, null)).toBe('—');
  });
});
