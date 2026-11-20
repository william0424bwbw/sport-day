// 即時連線測試（N5）：心跳沒有回應時主動重連、連線中定期查版本號當保險
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket } from './test-helpers';
import { DEAD_AFTER_MS, LIVE_CHECK_INTERVAL_MS, PING_INTERVAL_MS, startRealtime, type RealtimeHandle } from './realtime';

let doc: { visibilityState: string };
let handle: RealtimeHandle | null = null;

function start() {
  const calls = { open: 0, poll: 0, messages: [] as unknown[], states: [] as string[] };
  handle = startRealtime({
    projectId: 'p1',
    onOpen: () => calls.open++,
    onPoll: () => calls.poll++,
    onMessage: (m) => calls.messages.push(m),
    onStateChange: (s) => calls.states.push(s),
  });
  return calls;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  FakeWebSocket.reset();
  doc = { visibilityState: 'visible' };
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { protocol: 'https:', host: 'sport.test' });
});

afterEach(() => {
  handle?.stop();
  handle = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('心跳', () => {
  it('有收到 pong 就維持連線', async () => {
    start();
    const ws = FakeWebSocket.last;
    ws.open();
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
      (ws.onmessage as ((ev: unknown) => void) | null)?.({ data: 'pong' });
    }
    expect(ws.sent.filter((m) => m === 'ping').length).toBe(6);
    expect(ws.closed).toBe(false);
    expect(FakeWebSocket.instances.length).toBe(1);
  });

  it('超過約 60 秒沒收到任何訊息 → 主動關閉並重連', async () => {
    const calls = start();
    const ws = FakeWebSocket.last;
    ws.open();
    expect(calls.open).toBe(1);
    // 25、50 秒送心跳；75 秒時已超過 60 秒沒有回應
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 3);
    expect(ws.closed).toBe(true);
    expect(DEAD_AFTER_MS).toBeLessThan(PING_INTERVAL_MS * 3);
    // 走既有的重連流程（退避後建立新連線）
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeWebSocket.instances.length).toBe(2);
    FakeWebSocket.last.open();
    expect(calls.open).toBe(2);
    expect(calls.states.at(-1)).toBe('live');
  });

  it('計時器被暫停過（背景、休眠）不會直接判定斷線，先送心跳', async () => {
    start();
    const ws = FakeWebSocket.last;
    ws.open();
    // 模擬計時器暫停 3 分鐘：時間往前跳，但計時器只執行一次
    vi.setSystemTime(Date.now() + 180_000);
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
    expect(ws.closed).toBe(false);
    expect(ws.sent.at(-1)).toBe('ping');
  });

  it('回到前景（wake）時連線還在 → 送心跳', () => {
    start();
    const ws = FakeWebSocket.last;
    ws.open();
    handle?.wake();
    expect(ws.sent).toEqual(['ping']);
  });
});

describe('連線中的保險檢查', () => {
  it('live 時每 3 分鐘查一次版本號；畫面在背景時不查', async () => {
    const calls = start();
    const ws = FakeWebSocket.last;
    ws.open();
    const pong = () => (ws.onmessage as ((ev: unknown) => void) | null)?.({ data: 'pong' });
    const advance = async (ms: number) => {
      for (let t = 0; t < ms; t += PING_INTERVAL_MS) {
        await vi.advanceTimersByTimeAsync(Math.min(PING_INTERVAL_MS, ms - t));
        pong();
      }
    };
    await advance(LIVE_CHECK_INTERVAL_MS);
    expect(calls.poll).toBe(1);
    doc.visibilityState = 'hidden';
    await advance(LIVE_CHECK_INTERVAL_MS);
    expect(calls.poll).toBe(1);
    doc.visibilityState = 'visible';
    await advance(LIVE_CHECK_INTERVAL_MS);
    expect(calls.poll).toBe(2);
  });

  it('斷線後停止保險檢查（改由重連、輪詢處理）', async () => {
    const calls = start();
    const ws = FakeWebSocket.last;
    ws.open();
    ws.fail();
    await vi.advanceTimersByTimeAsync(LIVE_CHECK_INTERVAL_MS - 1);
    expect(calls.poll).toBe(0);
  });
});
