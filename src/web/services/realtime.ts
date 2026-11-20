// I4 / J4：即時同步連線（WebSocket，自動重連；連不上時退回輪詢）

import { PING, parseServerMessage, type ServerMessage } from '@shared/realtime';
import { wsUrl } from './api';

/** 心跳間隔 */
export const PING_INTERVAL_MS = 25_000;
/** 超過這麼久沒收到任何訊息（含 pong）就當作連線已死，主動關閉並重連 */
export const DEAD_AFTER_MS = 60_000;
/** 連線中（live）也定期查一次版本號當保險（萬一漏接推送）；畫面在背景時不查 */
export const LIVE_CHECK_INTERVAL_MS = 180_000;
/** 重連等待時間：1 秒起每次加倍，最多 30 秒（另加隨機抖動） */
export const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_MAX_MS = 30_000;
/** 連續失敗幾次後退回輪詢 */
export const MAX_WS_FAILURES = 3;
/** 輪詢間隔（備援） */
export const POLL_INTERVAL_MS = 30_000;
/** 輪詢期間，每隔多久再試一次 WebSocket */
export const WS_RETRY_WHILE_POLLING_MS = 60_000;

export type TransportState = 'connecting' | 'live' | 'polling';

export interface RealtimeOptions {
  projectId: string;
  /** 收到伺服器訊息 */
  onMessage(msg: ServerMessage): void;
  /** WebSocket 連線成功（含重連）：應立即查一次版本號，避免漏掉斷線期間的更新 */
  onOpen(): void;
  /** 輪詢時間到：查版本號 */
  onPoll(): void;
  /** 連線方式改變 */
  onStateChange(state: TransportState): void;
}

export interface RealtimeHandle {
  /** 立即重試連線（網路恢復、畫面回到前景時呼叫） */
  wake(): void;
  stop(): void;
  readonly state: TransportState;
}

/** 重連等待時間（含 ±25% 抖動，避免所有手機同時重連） */
export function backoffDelay(failures: number, random = Math.random): number {
  const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.max(0, failures - 1));
  return Math.round(Math.min(RECONNECT_MAX_MS, base * (0.75 + random() * 0.5)));
}

export function startRealtime(opts: RealtimeOptions): RealtimeHandle {
  let ws: WebSocket | null = null;
  let stopped = false;
  let failures = 0;
  let state: TransportState = 'connecting';
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let liveCheckTimer: ReturnType<typeof setInterval> | null = null;
  /** 最後收到訊息的時間、上一次心跳計時器執行的時間 */
  let lastMessageAt = 0;
  let lastTickAt = 0;

  const setState = (next: TransportState) => {
    if (next === state) return;
    state = next;
    opts.onStateChange(next);
  };

  const clearRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  };
  const clearPing = () => {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    if (liveCheckTimer) clearInterval(liveCheckTimer);
    liveCheckTimer = null;
  };
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const sendPing = (sock: WebSocket) => {
    try {
      if (sock.readyState === 1) sock.send(PING);
    } catch {
      // 送不出去時等 onclose 或下一次心跳處理
    }
  };
  const stopPolling = () => {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  };

  const startPolling = () => {
    setState('polling');
    if (!pollTimer) {
      pollTimer = setInterval(() => opts.onPoll(), POLL_INTERVAL_MS);
      // 剛退回輪詢時先查一次
      opts.onPoll();
    }
  };

  const scheduleRetry = (delay: number) => {
    clearRetry();
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  };

  const detach = (sock: WebSocket) => {
    sock.onopen = null;
    sock.onmessage = null;
    sock.onclose = null;
    sock.onerror = null;
  };

  const handleFailure = () => {
    failures++;
    if (failures >= MAX_WS_FAILURES) {
      startPolling();
      scheduleRetry(WS_RETRY_WHILE_POLLING_MS);
    } else {
      if (!pollTimer) setState('connecting');
      scheduleRetry(backoffDelay(failures));
    }
  };

  function connect() {
    if (stopped || ws) return;
    clearRetry();
    if (typeof WebSocket === 'undefined') {
      // 瀏覽器不支援：只用輪詢
      failures = MAX_WS_FAILURES;
      startPolling();
      return;
    }
    let sock: WebSocket;
    try {
      sock = new WebSocket(wsUrl(opts.projectId));
    } catch {
      handleFailure();
      return;
    }
    ws = sock;
    sock.onopen = () => {
      if (stopped) return;
      failures = 0;
      stopPolling();
      setState('live');
      clearPing();
      lastMessageAt = lastTickAt = Date.now();
      pingTimer = setInterval(() => {
        const now = Date.now();
        // 計時器被瀏覽器暫停過（畫面在背景、手機休眠）：不能用這段空白判斷連線死掉，先送心跳再看
        if (now - lastTickAt > PING_INTERVAL_MS * 2) lastMessageAt = Math.max(lastMessageAt, now - PING_INTERVAL_MS);
        lastTickAt = now;
        if (now - lastMessageAt > DEAD_AFTER_MS) {
          // 太久沒收到 pong：連線可能已經斷了但瀏覽器沒發現，主動關閉並走重連流程
          dropSocket(sock);
          return;
        }
        sendPing(sock);
      }, PING_INTERVAL_MS);
      liveCheckTimer = setInterval(() => {
        if (!hidden()) opts.onPoll();
      }, LIVE_CHECK_INTERVAL_MS);
      opts.onOpen();
    };
    sock.onmessage = (ev: MessageEvent) => {
      lastMessageAt = Date.now();
      if (stopped || typeof ev.data !== 'string') return;
      const msg = parseServerMessage(ev.data);
      if (msg) opts.onMessage(msg);
    };
    sock.onerror = () => {
      // 之後一定會觸發 onclose，在那裡處理
    };
    sock.onclose = () => onClosed(sock);
  }

  /** 連線關閉（含主動關閉）：走重連流程 */
  function onClosed(sock: WebSocket) {
    detach(sock);
    if (ws === sock) ws = null;
    clearPing();
    if (stopped) return;
    handleFailure();
  }

  /** 主動關閉沒有回應的連線並重連 */
  function dropSocket(sock: WebSocket) {
    try {
      sock.close(4000, 'heartbeat timeout');
    } catch {
      // 已關閉
    }
    onClosed(sock);
  }

  connect();

  return {
    get state() {
      return state;
    },
    wake() {
      if (stopped) return;
      if (ws) {
        // 回到前景：連線可能在背景時斷了，先送心跳；下一次心跳檢查時沒有回應就會重連
        sendPing(ws);
        return;
      }
      // 已經在輪詢時保留失敗次數（再失敗就繼續輪詢）；否則重新從 1 秒開始退避
      if (!pollTimer) failures = 0;
      connect();
    },
    stop() {
      stopped = true;
      clearRetry();
      clearPing();
      stopPolling();
      if (ws) {
        const sock = ws;
        ws = null;
        detach(sock);
        try {
          sock.close(1000, 'stop');
        } catch {
          // 已關閉
        }
      }
    },
  };
}
