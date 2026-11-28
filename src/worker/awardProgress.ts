// P11 頒獎進度（資料表見 migrations/0018_award_progress.sql；規則見 src/shared/awardProgress.ts）。
// 一次一個動作；點名「到了」用 SQL 的 json 函式在同一句改，兩台同時勾不同選手不會互相蓋掉。
import type { AwardOp, AwardProgress, AwardStatus } from '../shared/awardProgress.ts';

interface Row {
  unit_id: string;
  status: AwardStatus;
  arrived: string;
  queue_pos: number | null;
  updated_at: number;
  updated_by: string | null;
}

export async function readAwardProgress(db: D1Database, projectId: string): Promise<AwardProgress> {
  const rows = await db
    .prepare('SELECT unit_id, status, arrived, queue_pos, updated_at, updated_by FROM award_progress WHERE project_id = ?1')
    .bind(projectId)
    .all<Row>();
  const out: AwardProgress = {};
  for (const r of rows.results) {
    let arrived: string[] = [];
    try {
      const v: unknown = JSON.parse(r.arrived);
      if (Array.isArray(v)) arrived = v.filter((x): x is string => typeof x === 'string');
    } catch {
      arrived = [];
    }
    out[r.unit_id] = { status: r.status, arrived, queuePos: r.queue_pos, updatedAt: r.updated_at, updatedBy: r.updated_by };
  }
  return out;
}

const ensureRow = (db: D1Database, projectId: string, unitId: string, now: number, who: string) =>
  db
    .prepare(
      `INSERT INTO award_progress (project_id, unit_id, status, arrived, updated_at, updated_by)
       VALUES (?1, ?2, '', '[]', ?3, ?4) ON CONFLICT (project_id, unit_id) DO NOTHING`,
    )
    .bind(projectId, unitId, now, who);

/** 做一個動作（who = 'admin' 或組別 id） */
export async function applyAwardOp(db: D1Database, projectId: string, op: AwardOp, who: string, now: number): Promise<void> {
  if (op.op === 'reset') {
    await db.prepare('DELETE FROM award_progress WHERE project_id = ?1').bind(projectId).run();
    return;
  }
  if (op.op === 'call') {
    await db.batch([
      db
        .prepare("UPDATE award_progress SET status = 'done', updated_at = ?3, updated_by = ?4 WHERE project_id = ?1 AND status = 'calling' AND unit_id <> ?2")
        .bind(projectId, op.unitId, now, who),
      ensureRow(db, projectId, op.unitId, now, who),
      db
        .prepare("UPDATE award_progress SET status = 'calling', queue_pos = NULL, updated_at = ?3, updated_by = ?4 WHERE project_id = ?1 AND unit_id = ?2")
        .bind(projectId, op.unitId, now, who),
    ]);
    return;
  }
  if (op.op === 'status') {
    await db.batch([
      ensureRow(db, projectId, op.unitId, now, who),
      db
        .prepare('UPDATE award_progress SET status = ?3, queue_pos = NULL, updated_at = ?4, updated_by = ?5 WHERE project_id = ?1 AND unit_id = ?2')
        .bind(projectId, op.unitId, op.status, now, who),
    ]);
    return;
  }
  if (op.op === 'ready') {
    // 確定：還沒頒的才放進待頒，排在最後；退回：待頒的才改回還沒頒
    await db.batch([
      ensureRow(db, projectId, op.unitId, now, who),
      op.ready
        ? db
            .prepare(
              `UPDATE award_progress SET status = 'ready',
                 queue_pos = (SELECT COALESCE(MAX(queue_pos), 0) + 1 FROM award_progress WHERE project_id = ?1 AND status = 'ready'),
                 updated_at = ?3, updated_by = ?4
               WHERE project_id = ?1 AND unit_id = ?2 AND status = ''`,
            )
            .bind(projectId, op.unitId, now, who)
        : db
            .prepare("UPDATE award_progress SET status = '', queue_pos = NULL, updated_at = ?3, updated_by = ?4 WHERE project_id = ?1 AND unit_id = ?2 AND status = 'ready'")
            .bind(projectId, op.unitId, now, who),
    ]);
    return;
  }
  if (op.op === 'queue') {
    // 待頒的新順序：只改待頒的（同時被開始頒的不會被改回來）
    await db.batch(
      op.unitIds.map((id, i) =>
        db
          .prepare("UPDATE award_progress SET queue_pos = ?3, updated_at = ?4, updated_by = ?5 WHERE project_id = ?1 AND unit_id = ?2 AND status = 'ready'")
          .bind(projectId, id, i + 1, now, who),
      ),
    );
    return;
  }
  // 點名：加入（沒有才加）或拿掉
  await db.batch([
    ensureRow(db, projectId, op.unitId, now, who),
    db
      .prepare(
        `UPDATE award_progress SET
           arrived = CASE WHEN ?4 = 1
             THEN CASE WHEN EXISTS (SELECT 1 FROM json_each(arrived) WHERE value = ?3) THEN arrived ELSE json_insert(arrived, '$[#]', ?3) END
             ELSE (SELECT COALESCE(json_group_array(value), '[]') FROM json_each(arrived) WHERE value <> ?3)
           END,
           updated_at = ?5, updated_by = ?6
         WHERE project_id = ?1 AND unit_id = ?2`,
      )
      .bind(projectId, op.unitId, op.rowKey, op.arrived ? 1 : 0, now, who),
  ]);
}
