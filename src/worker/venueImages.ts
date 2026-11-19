// 場地地圖與賽程的檢錄處地圖（資料表見 migrations/0010_venue_maps.sql；共用型別見 src/shared/venueInfo.ts）
//   venue_images：每個場地最多兩張（venue 場地地圖、checkin 檢錄處地圖）
//   event_images：個別賽程的檢錄處地圖（checkin；沒有 = 用場地的）
// 所有人都能看，只有管理者能上傳、刪除。
import type { BaseMapMeta, EventImageMeta, VenueImageMeta } from '../shared/venueInfo.ts';

/** 圖片屬於場地或賽程 */
export type ImageOwner = 'venue' | 'event';

// 表名、欄位名由程式固定（不是使用者輸入）
const TABLE: Record<ImageOwner, { table: string; id: string; parent: string }> = {
  venue: { table: 'venue_images', id: 'venue_id', parent: 'venues' },
  event: { table: 'event_images', id: 'event_id', parent: 'events' },
};

interface MetaRow {
  owner_id: string;
  kind: string;
  size: number;
  updated_at: number;
}

/**
 * 這個專案有哪些圖片（不含內容）。
 * 賽程的圖片只列出目前還存在的賽程（刪掉的賽程圖片保留在資料表，從版本紀錄還原賽程時就會再出現）。
 */
export async function listImages(
  db: D1Database,
  projectId: string,
): Promise<{ images: VenueImageMeta[]; eventImages: EventImageMeta[]; baseMaps: BaseMapMeta[] }> {
  const [venues, events] = await db.batch([
    db.prepare('SELECT venue_id AS owner_id, kind, size, updated_at FROM venue_images WHERE project_id = ?1 ORDER BY venue_id, kind').bind(projectId),
    db
      .prepare(
        `SELECT i.event_id AS owner_id, i.kind, i.size, i.updated_at FROM event_images i
          WHERE i.project_id = ?1 AND EXISTS (SELECT 1 FROM events e WHERE e.project_id = i.project_id AND e.id = i.event_id)
          ORDER BY i.event_id, i.kind`,
      )
      .bind(projectId),
  ]);
  return {
    images: (venues.results as unknown as MetaRow[]).map((r) => ({
      venueId: r.owner_id,
      kind: r.kind as VenueImageMeta['kind'],
      size: r.size,
      updatedAt: r.updated_at,
    })),
    eventImages: (events.results as unknown as MetaRow[]).map((r) => ({
      eventId: r.owner_id,
      kind: r.kind as EventImageMeta['kind'],
      size: r.size,
      updatedAt: r.updated_at,
    })),
    baseMaps: await listBaseMaps(db, projectId),
  };
}

/** 圖片內容；沒有 = null */
export async function readImage(
  db: D1Database,
  owner: ImageOwner,
  projectId: string,
  ownerId: string,
  kind: string,
): Promise<{ mime: string; data: Uint8Array; updatedAt: number } | null> {
  const t = TABLE[owner];
  const row = await db
    .prepare(`SELECT mime, data, updated_at FROM ${t.table} WHERE project_id = ?1 AND ${t.id} = ?2 AND kind = ?3`)
    .bind(projectId, ownerId, kind)
    .first<{ mime: string; data: ArrayBuffer | number[]; updated_at: number }>();
  if (!row) return null;
  // D1 的 BLOB 依版本可能是 ArrayBuffer 或數字陣列
  const data = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data);
  return { mime: row.mime, data, updatedAt: row.updated_at };
}

/** 場地或賽程是否存在於雲端的賽程（上傳前檢查，避免存到打錯或還沒存檔的 id） */
export async function ownerExists(db: D1Database, owner: ImageOwner, projectId: string, ownerId: string): Promise<boolean> {
  const row = await db.prepare(`SELECT 1 AS ok FROM ${TABLE[owner].parent} WHERE project_id = ?1 AND id = ?2`).bind(projectId, ownerId).first();
  return Boolean(row);
}

/** 上傳或取代一張圖片，回傳大小與更新時間 */
export async function putImage(
  db: D1Database,
  owner: ImageOwner,
  projectId: string,
  ownerId: string,
  kind: string,
  mime: string,
  data: ArrayBuffer,
): Promise<{ size: number; updatedAt: number }> {
  const t = TABLE[owner];
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO ${t.table} (project_id, ${t.id}, kind, mime, data, size, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (project_id, ${t.id}, kind) DO UPDATE SET
         mime = excluded.mime, data = excluded.data, size = excluded.size, updated_at = excluded.updated_at`,
    )
    .bind(projectId, ownerId, kind, mime, data, data.byteLength, now)
    .run();
  return { size: data.byteLength, updatedAt: now };
}

export async function deleteImage(db: D1Database, owner: ImageOwner, projectId: string, ownerId: string, kind: string): Promise<boolean> {
  const t = TABLE[owner];
  const res = await db.prepare(`DELETE FROM ${t.table} WHERE project_id = ?1 AND ${t.id} = ?2 AND kind = ?3`).bind(projectId, ownerId, kind).run();
  return (res.meta.changes ?? 0) > 0;
}

// ---- 校園地圖（底圖） ----

interface BaseMapRow {
  id: string;
  name: string;
  size: number;
  updated_at: number;
}

export async function listBaseMaps(db: D1Database, projectId: string): Promise<BaseMapMeta[]> {
  const res = await db
    .prepare('SELECT id, name, size, updated_at FROM base_maps WHERE project_id = ?1 ORDER BY updated_at, id')
    .bind(projectId)
    .all<BaseMapRow>();
  return res.results.map((r) => ({ id: r.id, name: r.name, size: r.size, updatedAt: r.updated_at }));
}

export async function readBaseMap(db: D1Database, projectId: string, mapId: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const row = await db
    .prepare('SELECT mime, data FROM base_maps WHERE project_id = ?1 AND id = ?2')
    .bind(projectId, mapId)
    .first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) return null;
  const data = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data);
  return { mime: row.mime, data };
}

/** 上傳或取代；name = null 時保留原本的名稱（取代圖片） */
export async function putBaseMap(
  db: D1Database,
  projectId: string,
  mapId: string,
  name: string | null,
  mime: string,
  data: ArrayBuffer,
): Promise<BaseMapMeta> {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO base_maps (project_id, id, name, mime, data, size, updated_at) VALUES (?1, ?2, COALESCE(?3, '校園地圖'), ?4, ?5, ?6, ?7)
       ON CONFLICT (project_id, id) DO UPDATE SET
         name = COALESCE(?3, base_maps.name), mime = excluded.mime, data = excluded.data, size = excluded.size, updated_at = excluded.updated_at`,
    )
    .bind(projectId, mapId, name, mime, data, data.byteLength, now)
    .run();
  const row = await db.prepare('SELECT id, name, size, updated_at FROM base_maps WHERE project_id = ?1 AND id = ?2').bind(projectId, mapId).first<BaseMapRow>();
  return { id: row!.id, name: row!.name, size: row!.size, updatedAt: row!.updated_at };
}

/** 改名稱（圖片不變）；沒有這張 = false */
export async function renameBaseMap(db: D1Database, projectId: string, mapId: string, name: string): Promise<boolean> {
  const res = await db.prepare('UPDATE base_maps SET name = ?3 WHERE project_id = ?1 AND id = ?2').bind(projectId, mapId, name).run();
  return (res.meta.changes ?? 0) > 0;
}

export async function deleteBaseMap(db: D1Database, projectId: string, mapId: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM base_maps WHERE project_id = ?1 AND id = ?2').bind(projectId, mapId).run();
  return (res.meta.changes ?? 0) > 0;
}
