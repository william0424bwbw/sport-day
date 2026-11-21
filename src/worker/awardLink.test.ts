// 獎狀名單連結（src/worker/awardLink.ts）：用 Node 內建的 SQLite 套用全部 migrations 後實際執行 SQL，
// 確認代碼只存雜湊、換新後舊代碼失效、停用後失效、別的專案不能用，以及名單只有已公布的決賽。
import { beforeEach, describe, expect, it } from 'vitest';
import { AWARD_TOKEN_RE } from '../shared/awardList.ts';
import { projectDataSchema } from '../shared/schema.ts';
import type { RosterEntry } from '../shared/roster.ts';
import { AWARD_LINK_SECRET, checkAwardToken, createAwardLink, disableAwardLink, getAwardLinkMeta, newAwardToken, readAwardList } from './awardLink.ts';
import { writeProject } from './db.ts';
import { publishUnit, writeUnit } from './results.ts';
import { replaceRoster } from './roster.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';

const P = 'award-test';
let db: D1;

beforeEach(() => {
  db = d1(migratedDb());
});

describe('連結代碼', () => {
  it('隨機產生、至少 128 位元（base64url 24 個字），每次都不同', () => {
    const a = newAwardToken();
    const b = newAwardToken();
    expect(a).toMatch(AWARD_TOKEN_RE);
    expect(a).toHaveLength(24);
    expect(a).not.toBe(b);
  });

  it('產生、檢查、換新（舊的失效）、停用', async () => {
    expect(await getAwardLinkMeta(db, P)).toEqual({ enabled: false, updatedAt: null });
    expect(await checkAwardToken(db, P, newAwardToken())).toBe(false);

    const first = await createAwardLink(db, P, 100);
    expect(first).toMatchObject({ enabled: true, updatedAt: 100 });
    expect(await getAwardLinkMeta(db, P)).toEqual({ enabled: true, updatedAt: 100 });
    expect(await checkAwardToken(db, P, first.token)).toBe(true);
    expect(await checkAwardToken(db, 'other-project', first.token)).toBe(false);
    expect(await checkAwardToken(db, P, '')).toBe(false);
    expect(await checkAwardToken(db, P, first.token.slice(0, -1))).toBe(false);

    // 資料庫裡只有雜湊，沒有原本的代碼
    const stored = await db.prepare('SELECT value FROM project_secrets WHERE project_id = ?1 AND name = ?2').bind(P, AWARD_LINK_SECRET).first<{ value: string }>();
    expect(stored?.value).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.value).not.toContain(first.token);

    const second = await createAwardLink(db, P, 200);
    expect(second.token).not.toBe(first.token);
    expect(await checkAwardToken(db, P, first.token)).toBe(false);
    expect(await checkAwardToken(db, P, second.token)).toBe(true);

    await disableAwardLink(db, P);
    expect(await checkAwardToken(db, P, second.token)).toBe(false);
    expect(await getAwardLinkMeta(db, P)).toEqual({ enabled: false, updatedAt: null });
  });
});

// 姓名都是假的
const entry = (classCode: string, name: string): RosterEntry => ({
  id: `${classCode}-立定跳遠-男-1`,
  classCode,
  grade: Number(classCode[0]),
  item: '立定跳遠',
  gender: '男',
  slot: 1,
  reserve: false,
  seat: null,
  name,
});
const row = (classCode: string, mark: string) => ({ key: `${classCode}-立定跳遠-男-1`, classCode, heat: null, lane: null, mark, status: '' as const, place: null });

describe('獎狀名單的內容（readAwardList）', () => {
  it('沒有這個專案 = null', async () => {
    expect(await readAwardList(db, 'nope')).toBeNull();
  });

  it('只有已公布決賽的名次（全名）；草稿的姓名、成績不會出現', async () => {
    const project = projectDataSchema.parse({
      venues: [{ id: 'S', name: '司令台' }],
      dates: [{ id: 'd1', label: '12/14 (一)' }],
      events: [
        { id: 'e1', dateId: 'd1', venueIds: ['S'], startMin: 480, endMin: 500, title: '六年級立定跳遠' },
        { id: 'e2', dateId: 'd1', venueIds: ['S'], startMin: 500, endMin: 520, title: '五年級立定跳遠' },
        { id: 'e3', dateId: 'd1', venueIds: ['S'], startMin: 600, endMin: 620, title: '頒獎：五六年級田賽' },
      ],
      settings: { meetName: '測試運動會' },
    });
    await writeProject(db, P, project, { currentVersion: null });
    await replaceRoster(db, P, ['501', '601', '602'], [entry('601', '王小明'), entry('602', '李大同'), entry('501', '陳草稿')]);
    await writeUnit(db, P, '6-立定跳遠-男-final', { rows: [row('601', '1.85'), row('602', '1.92')] }, 'admin');
    await publishUnit(db, P, '6-立定跳遠-男-final', true);
    await writeUnit(db, P, '5-立定跳遠-男-final', { rows: [row('501', '1.77')] }, 'admin');

    const data = await readAwardList(db, P);
    expect(data?.meetName).toBe('測試運動會');
    expect(data?.batches.map((b) => b.title)).toContain('頒獎：五六年級田賽');
    const units = data!.batches.flatMap((b) => b.units);
    expect(units.find((u) => u.unitId === '6-立定跳遠-男-final')?.rows.map((r) => [r.place, r.name])).toEqual([
      [1, '李大同'],
      [2, '王小明'],
    ]);
    expect(units.find((u) => u.unitId === '5-立定跳遠-男-final')).toMatchObject({ published: false, rows: [] });
    const text = JSON.stringify(data);
    expect(text).not.toContain('陳草稿');
    expect(text).not.toContain('1.77');
  });
});
