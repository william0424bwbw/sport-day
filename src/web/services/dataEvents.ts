// N5：名單、抽籤、成績在雲端更新了（WebSocket 推送，或重新連線後可能漏接）→ 通知各 store 重新讀取。
import type { DataKind } from '@shared/realtime';

export interface DataChange {
  kind: DataKind;
  /** 只動到還沒公布的成績（一般人不必重新讀取） */
  draft?: boolean;
}

type Listener = (change: DataChange) => void;

const listeners = new Set<Listener>();

/** 訂閱資料更新；回傳取消訂閱的函式 */
export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitDataChanged(change: DataChange): void {
  for (const listener of [...listeners]) {
    try {
      listener(change);
    } catch (err) {
      console.error('資料更新通知處理失敗', err);
    }
  }
}

/**
 * 很多裝置同時收到推送時錯開重新讀取（0～maxMs 隨機），同一段時間內的多次推送只讀一次。
 * 回傳的函式可以重複呼叫；cancel() 取消還沒執行的讀取。
 */
export function jittered(run: () => void, maxMs = 2_000): { (): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, Math.round(Math.random() * maxMs));
  };
  fire.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return fire;
}
