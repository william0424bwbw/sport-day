// WebSocket 訊息格式（Durable Object ProjectRoom ⇄ 前端）

/** 和賽程分開存的資料：名單、抽籤、成績、賽前準備的待辦寫入後也會廣播（N5） */
export type DataKind = 'roster' | 'draws' | 'results' | 'prep' | 'awards';

/** awards = 頒獎進度（P11） */
export const DATA_KINDS: readonly DataKind[] = ['roster', 'draws', 'results', 'prep', 'awards'];

/** 伺服器 → 前端 */
export type ServerMessage =
  /** 連線成功，附上目前版本號與線上人數 */
  | { type: 'hello'; updatedAt: number | null; online: number }
  /**
   * 賽程已更新，前端應重新下載（若 updatedAt 與本機不同）。
   * 帶 kind = 名單、抽籤或成績更新了（賽程沒變；updatedAt 是目前的賽程版本號，舊版前端比對後不會重新下載）。
   * draft = 只動到還沒公布的成績（一般人看不到，不必重新讀取）。
   */
  | { type: 'updated'; updatedAt: number | null; kind?: DataKind; draft?: boolean }
  /** 線上人數變動 */
  | { type: 'presence'; online: number };

/** 前端 → 伺服器（目前只有心跳；心跳由 setWebSocketAutoResponse 自動回覆，不喚醒 Durable Object） */
export const PING = 'ping';
export const PONG = 'pong';

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const msg = JSON.parse(raw) as ServerMessage;
    if (msg && typeof msg === 'object' && typeof msg.type === 'string') return msg;
  } catch {
    // 非 JSON（例如 pong）
  }
  return null;
}
