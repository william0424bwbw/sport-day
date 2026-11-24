// 頒獎進度（src/worker/awardProgress.ts）：用 Node 內建的 SQLite 套用全部 migrations 後實際執行 SQL
import { beforeEach, describe, expect, it } from 'vitest';
import { applyAwardOp, readAwardProgress } from './awardProgress.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';

const P = 'award-test';
let db: D1;

beforeEach(() => {
  db = d1(migratedDb());
});

describe('頒獎進度', () => {
  it('開始頒下一項：原本頒獎中的改成已頒，全場只有一項頒獎中', async () => {
    await applyAwardOp(db, P, { op: 'call', unitId: 'u1' }, 'announce', 10);
    await applyAwardOp(db, P, { op: 'call', unitId: 'u2' }, 'announce', 20);
    const p = await readAwardProgress(db, P);
    expect(p.u1).toMatchObject({ status: 'done', updatedAt: 20, updatedBy: 'announce' });
    expect(p.u2).toMatchObject({ status: 'calling', updatedAt: 20 });
    await applyAwardOp(db, P, { op: 'status', unitId: 'u1', status: '' }, 'admin', 30);
    expect((await readAwardProgress(db, P)).u1.status).toBe('');
  });

  it('點名：加了不重複、可以拿掉，不影響別人', async () => {
    await applyAwardOp(db, P, { op: 'arrived', unitId: 'u1', rowKey: 'k1', arrived: true }, 'announce', 1);
    await applyAwardOp(db, P, { op: 'arrived', unitId: 'u1', rowKey: 'k1', arrived: true }, 'announce', 2);
    await applyAwardOp(db, P, { op: 'arrived', unitId: 'u1', rowKey: 'k2', arrived: true }, 'announce', 3);
    expect((await readAwardProgress(db, P)).u1.arrived).toEqual(['k1', 'k2']);
    await applyAwardOp(db, P, { op: 'arrived', unitId: 'u1', rowKey: 'k1', arrived: false }, 'announce', 4);
    expect((await readAwardProgress(db, P)).u1.arrived).toEqual(['k2']);
    await applyAwardOp(db, P, { op: 'arrived', unitId: 'u1', rowKey: 'k2', arrived: false }, 'announce', 5);
    expect((await readAwardProgress(db, P)).u1.arrived).toEqual([]);
  });

  it('全部重來：清掉這個專案的進度', async () => {
    await applyAwardOp(db, P, { op: 'call', unitId: 'u1' }, 'admin', 1);
    await applyAwardOp(db, 'other', { op: 'call', unitId: 'u1' }, 'admin', 1);
    await applyAwardOp(db, P, { op: 'reset' }, 'admin', 2);
    expect(await readAwardProgress(db, P)).toEqual({});
    expect(Object.keys(await readAwardProgress(db, 'other'))).toEqual(['u1']);
  });
});
