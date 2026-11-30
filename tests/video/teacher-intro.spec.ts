import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// 導師使用介紹影片（手機、電腦各一支）。由 scripts/make-video.sh 呼叫，VIDEO_DIR 底下要有：
//   data/schedule.json（GET /api/projects/:id 的內容）、data/roster.json、data/draws.json、data/results.json（備份檔）、data/map.png（校園地圖）
//   audio/durations.json（旁白每段秒數；id → 秒）
// 輸出：VIDEO_DIR/out/<layout>-frames/*.jpg 與 <layout>-timeline.json（畫面時間戳、每段旁白開始的時間），由 make-video 組成影片
// 時間固定在 12/19（六）09:40（正在比 100M + 60M 決賽）；導師身分、遮名。

const DIR = process.env.VIDEO_DIR ?? '';
const PID = 'school-sports-115';
const TOKEN = 'e2e-admin-token';
const AUTH = { Authorization: `Bearer ${TOKEN}` };
const API_PORT = Number(process.env.E2E_API_PORT ?? 8799);
const durations: Record<string, number> = DIR ? JSON.parse(readFileSync(path.join(DIR, 'audio/durations.json'), 'utf8')) : {};
const data = (f: string) => path.join(DIR, 'data', f);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.skip(!DIR, '需要 VIDEO_DIR');
  // 校園地圖
  const mapId = 'map-video';
  const up = await request.put(`/api/projects/${PID}/base-maps/${mapId}?name=${encodeURIComponent('決賽場地表')}`, {
    headers: { ...AUTH, 'Content-Type': 'image/png' },
    data: readFileSync(data('map.png')),
  });
  expect(up.ok()).toBe(true);
  // 賽程與設定（圈改成這張地圖）
  const p = JSON.parse(readFileSync(data('schedule.json'), 'utf8'));
  const remap = (m: { mapId: string } | undefined) => (m ? { ...m, mapId } : m);
  for (const v of p.venues) {
    v.mapMarker = remap(v.mapMarker);
    v.checkInMarker = remap(v.checkInMarker);
  }
  const areas = Object.fromEntries(Object.entries(p.settings?.classAreas ?? {}).map(([k, m]) => [k, remap(m as { mapId: string })]));
  const settings = { ...p.settings, classAreas: areas, homeView: 'auto', rosterNameMode: 'mask' };
  const put = await request.put(`/api/projects/${PID}`, {
    headers: { ...AUTH, 'Content-Type': 'application/json' },
    data: { venues: p.venues, dates: p.dates, events: p.events, settings },
  });
  expect(put.ok(), await put.text()).toBe(true);
  // 名單、抽籤、成績（用還原工具寫入本機）
  for (const kind of ['roster', 'draws', 'results']) {
    execFileSync('node', ['scripts/lib/import-competition.mjs', PID, kind, data(`${kind}.json`)], {
      env: { ...process.env, WORKER_URL: `http://127.0.0.1:${API_PORT}`, ADMIN_TOKEN: TOKEN },
      stdio: 'inherit',
    });
  }
  // 還原工具不含「公布給導師」：依備份把有公布的年級公布
  const draws = JSON.parse(readFileSync(data('draws.json'), 'utf8')) as { published?: Record<string, number> };
  for (const grade of Object.keys(draws.published ?? {})) {
    const r = await request.post(`/api/projects/${PID}/draws/publish`, { headers: AUTH, data: { grade: Number(grade), published: true } });
    expect(r.ok(), await r.text()).toBe(true);
  }
});

// ---- 畫面上的字幕、標題卡、點擊提示（每次換頁都重新注入） ----
function overlayScript(mobile: boolean) {
  const w = window as unknown as Record<string, unknown>;
  const css = `
    #v-cap{position:fixed;left:50%;transform:translateX(-50%);bottom:${mobile ? 92 : 36}px;z-index:2147483647;max-width:${mobile ? 92 : 70}vw;
      background:rgba(15,23,42,.86);color:#fff;font:600 ${mobile ? 17 : 26}px/1.45 "Microsoft JhengHei","Noto Sans TC",sans-serif;
      padding:${mobile ? '8px 12px' : '10px 22px'};border-radius:12px;text-align:center;pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.25)}
    #v-card{position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${mobile ? 14 : 22}px;
      background:linear-gradient(160deg,#1d4ed8,#4f46e5);color:#fff;text-align:center;padding:24px;font-family:"Microsoft JhengHei","Noto Sans TC",sans-serif}
    #v-card h1{font-size:${mobile ? 30 : 56}px;font-weight:800;margin:0;line-height:1.3}
    #v-card p{font-size:${mobile ? 18 : 30}px;margin:0;opacity:.92;line-height:1.5}
    .v-tap{position:fixed;z-index:2147483647;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:4px solid #f43f5e;
      background:rgba(244,63,94,.25);pointer-events:none;animation:vtap .9s ease-out forwards}
    @keyframes vtap{0%{transform:scale(.4);opacity:1}100%{transform:scale(1.6);opacity:0}}`;
  const ensure = () => {
    if (!document.getElementById('v-style')) {
      const s = document.createElement('style');
      s.id = 'v-style';
      s.textContent = css;
      document.head.appendChild(s);
    }
  };
  w.__cap = (text: string) => {
    ensure();
    let el = document.getElementById('v-cap');
    if (!text) return el?.remove();
    if (!el) {
      el = document.createElement('div');
      el.id = 'v-cap';
      document.body.appendChild(el);
    }
    el.textContent = text;
  };
  w.__card = (title: string, sub: string) => {
    ensure();
    document.getElementById('v-card')?.remove();
    if (!title) return;
    const el = document.createElement('div');
    el.id = 'v-card';
    el.innerHTML = `<h1></h1><p></p>`;
    el.querySelector('h1')!.textContent = title;
    el.querySelector('p')!.textContent = sub;
    document.body.appendChild(el);
  };
  w.__tap = (x: number, y: number) => {
    ensure();
    const el = document.createElement('div');
    el.className = 'v-tap';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  };
}

for (const layout of ['mobile', 'desktop'] as const) {
  test(`導師介紹影片（${layout}）`, async ({ browser }) => {
    const mobile = layout === 'mobile';
    const size = mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 };
    // 手機 780×1688、電腦 1920×1080（實際像素）
    const dsf = mobile ? 2 : 1.5;
    const context = await browser.newContext({
      ...(mobile ? devices['Pixel 7'] : {}),
      viewport: size,
      deviceScaleFactor: dsf,
      locale: 'zh-TW',
      timezoneId: 'Asia/Taipei',
    });
    const page = await context.newPage();
    // 錄影：連續截圖（高畫質 JPEG＋時間戳），之後用 ffmpeg 依時間戳組成影片。
    // 不用 Page.startScreencast：它最大只輸出 CSS 像素（390×844、1280×720），maxWidth 給更大也不會放大，影片很糊；
    // 截圖會套用 deviceScaleFactor（手機 780×1688、電腦 1920×1080）
    const frameDir = path.join(DIR, 'out', `${layout}-frames`);
    rmSync(frameDir, { recursive: true, force: true });
    mkdirSync(frameDir, { recursive: true });
    const frames: { file: string; ts: number }[] = [];
    let recording = true;
    // 點擊、選選單時先暫停截圖：scale: 'device' 截圖會暫時切換畫面設定，和點擊同時進行時點擊可能卡住
    let paused = false;
    let shooting: Promise<unknown> = Promise.resolve();
    const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
      paused = true;
      await shooting;
      try {
        return await fn();
      } finally {
        paused = false;
      }
    };
    const recorder = (async () => {
      while (recording) {
        if (paused) {
          await new Promise((r) => setTimeout(r, 20));
          continue;
        }
        const ts = Date.now();
        try {
          // 直接呼叫 CDP 的 Page.captureScreenshot 也只有 CSS 像素；Playwright 的 scale: 'device' 才會套用 deviceScaleFactor
          const shot = page.screenshot({ type: 'jpeg', quality: 90, scale: 'device', animations: 'allow', caret: 'initial', timeout: 5_000 });
          shooting = shot.catch(() => {});
          const buf = await shot;
          const file = `${String(frames.length).padStart(5, '0')}.jpg`;
          writeFileSync(path.join(frameDir, file), buf);
          frames.push({ file, ts });
        } catch {
          // 換頁中截不到：跳過這一格
        }
        const wait = 66 - (Date.now() - ts); // 最多約每秒 15 格
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    })();
    const t0 = Date.now();
    const timeline: { id: string; at: number }[] = [];
    await page.clock.setFixedTime(new Date('2026-12-19T09:40:00+08:00'));
    await page.addInitScript(overlayScript, mobile);

    const cap = (text: string) => page.evaluate((t) => (window as unknown as { __cap: (s: string) => void }).__cap(t), text);
    const card = (title: string, sub = '') =>
      page.evaluate(([a, b]) => (window as unknown as { __card: (x: string, y: string) => void }).__card(a, b), [title, sub]);
    /** 顯示點擊位置再點 */
    const tap = async (loc: Locator) => {
      await loc.scrollIntoViewIfNeeded();
      const box = await loc.boundingBox();
      if (box) await page.evaluate(([x, y]) => (window as unknown as { __tap: (a: number, b: number) => void }).__tap(x, y), [box.x + box.width / 2, box.y + box.height / 2]);
      await page.waitForTimeout(350);
      await quiet(() => loc.click());
    };
    const pick = async (loc: Locator, value: string) => {
      const box = await loc.boundingBox();
      if (box) await page.evaluate(([x, y]) => (window as unknown as { __tap: (a: number, b: number) => void }).__tap(x, y), [box.x + box.width / 2, box.y + box.height / 2]);
      await page.waitForTimeout(350);
      await quiet(() => loc.selectOption(value));
    };
    const openDialogs = () => page.locator('dialog[open]').count();
    /** 關最上面的視窗：按「關閉」，沒關掉就按 Esc */
    const closeDialog = async () => {
      const before = await openDialogs();
      if (!before) return;
      const btn = page.locator('dialog[open]').last().getByRole('button', { name: '關閉' }).first();
      if (await btn.isVisible().catch(() => false)) await tap(btn).catch(() => {});
      await page.waitForTimeout(400);
      if ((await openDialogs()) >= before) {
        await quiet(() => page.keyboard.press('Escape'));
        await page.waitForTimeout(400);
      }
    };
    /** 把殘留的視窗全部關掉（每段開始前） */
    const closeAll = async () => {
      for (let i = 0; i < 4 && (await openDialogs()) > 0; i++) await closeDialog();
    };
    /** 一段旁白：字幕 → 動作 → 等到旁白唸完 */
    const scene = async (id: string, text: string, act: () => Promise<void> = async () => {}) => {
      const audioId = durations[`${id}_${layout}`] ? `${id}_${layout}` : id;
      const start = Date.now();
      timeline.push({ id: audioId, at: start - t0 });
      await closeAll();
      await cap(text);
      await act();
      const rest = start + (durations[audioId] ?? 4) * 1000 + 500 - Date.now();
      if (rest > 0) await page.waitForTimeout(rest);
    };

    await page.goto('/?role=teacher');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);

    await scene('title', '', async () => {
      await card('大灣國小運動會賽程系統', '導師使用說明');
    });
    await card('');

    await scene('open', '點導師連結就能看，不用帳號、不用安裝 App；建議加到手機主畫面');

    if (mobile) {
      await scene('today', '「今日」：正在進行的比賽、下一項幾分鐘後檢錄', async () => {
        await quiet(() => page.mouse.wheel(0, 250));
      });
    } else {
      await scene('today', '電腦版打開是「時間表」：紅線是現在時間', async () => {
        await expect(page.getByTestId('now-line').first()).toBeVisible();
      });
    }

    let view: Locator;
    await scene('grade', '年級 → 選年級 → 選班級', async () => {
      if (mobile) await tap(page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }));
      else await tap(page.getByTestId('view-grade'));
      view = page.getByTestId('grade-schedule');
      await expect(view).toBeVisible();
      await page.waitForTimeout(500);
      await pick(view.getByTestId('grade-audiences'), '三年級');
      await page.waitForTimeout(700);
      await pick(view.getByTestId('grade-classes'), '301');
    });

    await scene('roster', '每個項目下面列出本班選手：號碼、第幾組第幾道（姓名會遮一個字）', async () => {
      const lane = page.getByText(/第\d+組第\d+道/).first();
      await lane.scrollIntoViewIfNeeded();
      await quiet(() => page.mouse.wheel(0, mobile ? -120 : -200));
    });

    await scene('rest', '點「本班休息區」看班級在操場的位置', async () => {
      await quiet(() => page.mouse.wheel(0, -3000));
      await page.waitForTimeout(400);
      await tap(view.getByTestId('class-area-link'));
      await page.waitForTimeout(durations.rest * 1000 - 2200);
      await closeDialog();
    });

    await scene('detail', '點項目看細節：比賽時間、檢錄時間與地點；藍色虛線可以點開地圖', async () => {
      const row = view.getByTestId('grade-row').filter({ hasText: '60M' }).first();
      await tap(row);
      await page.waitForTimeout(2500);
      const panel = mobile ? page.getByRole('dialog').last() : page.getByTestId('inspector');
      const link = panel.getByTestId('venue-map-link').first();
      if (await link.isVisible().catch(() => false)) {
        await tap(link);
        await page.waitForTimeout(3500);
        await closeDialog();
      }
      await page.waitForTimeout(800);
      if (mobile) await closeDialog();
      // 關地圖時側欄有時會一起關（Esc），還開著才按「關閉細節」
      else if (await page.getByTestId('inspector-close').isVisible().catch(() => false)) await tap(page.getByTestId('inspector-close'));
    });

    await scene('print', '「簡易賽程表」：列印，或存成圖片傳到班級群組', async () => {
      await quiet(() => page.mouse.wheel(0, -3000));
      await tap(view.getByRole('button', { name: /簡易賽程表/ }));
      await page.waitForTimeout(durations.print * 1000 - 1800);
      await closeDialog();
    });

    await scene('results', '切到「成績」：大會公布的成績，本班名次會標出來', async () => {
      await tap(view.getByTestId('grade-modes').getByRole('radio', { name: '成績' }));
      await page.waitForTimeout(600);
      await pick(view.getByTestId('grade-audiences'), '二年級');
      await page.waitForTimeout(600);
      await pick(view.getByTestId('grade-classes'), '201');
      await page.waitForTimeout(1500);
      await quiet(() => page.mouse.wheel(0, mobile ? 350 : 250));
    });

    await scene('champion', '「總錦標」：各班積分排名', async () => {
      await quiet(() => page.mouse.wheel(0, -3000));
      await tap(view.getByTestId('grade-modes').getByRole('radio', { name: '總錦標' }));
      await page.waitForTimeout(1200);
      await quiet(() => page.mouse.wheel(0, mobile ? 250 : 150));
    });

    await scene('sync', '體育組一改時間、公布成績，畫面幾秒內自動更新', async () => {
      await quiet(() => page.mouse.wheel(0, -3000));
      await tap(view.getByTestId('grade-modes').getByRole('radio', { name: '賽程' }));
    });

    await scene('end', '', async () => {
      await cap('');
      await card('有問題請洽體育組', '祝運動會順利！');
    });
    await page.waitForTimeout(800);

    recording = false;
    await recorder;
    await context.close();
    writeFileSync(path.join(DIR, 'out', `${layout}-timeline.json`), JSON.stringify({ t0, end: Date.now(), timeline, frames }));
  });
}
