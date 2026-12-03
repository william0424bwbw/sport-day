// 當天操作卡（docs/guide/card-*.md）的簡易 Markdown 轉換：只支援這三份用到的語法。
// 標題（# ##）、段落、整段粗體（當小標）、粗體 **…**、程式碼 `…`、清單（- 、- [ ] 勾選框）、
// 編號清單（1. ，可接縮排的子清單）、表格、底線空白（＿＿＿，給學校手寫）。
// 轉成資料結構（不是 HTML 字串），由 DutyCardSheet 用 React 畫出來，不會有 HTML 注入的問題。

/** 文件裡寫死的網址；列印時換成目前網站的網址（location.origin） */
export const DOC_ORIGIN = 'https://sport-day.teacherbear.workers.dev';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold'; v: Inline[] }
  | { t: 'code'; v: string }
  /** 底線空白（＿＿＿），n = 原本幾個字寬 */
  | { t: 'blank'; n: number };

export interface ListItem {
  /** 編號清單的號碼（照 md 原本寫的，跨小標也能接續）；一般清單 null */
  n: number | null;
  /** 「- [ ]」勾選框 */
  check: boolean;
  text: Inline[];
  /** 縮排的子清單 */
  children: ListItem[];
}

export type Block =
  | { t: 'h1'; text: Inline[] }
  | { t: 'h2'; text: Inline[] }
  /** 整段只有粗體的段落：當小標（例「**賽前**」） */
  | { t: 'sub'; text: Inline[] }
  | { t: 'p'; text: Inline[] }
  | { t: 'list'; ordered: boolean; items: ListItem[] }
  | { t: 'table'; header: Inline[][]; rows: Inline[][][] };

const BLANK = /＿+|_{3,}/;

/** 行內語法：**粗體**、`程式碼`、＿＿＿ 空白 */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('**', i)) {
      const end = src.indexOf('**', i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: 'bold', v: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (src[i] === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: 'code', v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    const blank = BLANK.exec(src.slice(i));
    if (blank && blank.index === 0) {
      flush();
      out.push({ t: 'blank', n: blank[0].length });
      i += blank[0].length;
      continue;
    }
    text += src[i];
    i += 1;
  }
  flush();
  return out;
}

/** 表格一列：| a | b | → ['a', 'b'] */
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const isTableSep = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
const LIST = /^(\s*)(?:([-*])|(\d+)\.)\s+(.*)$/;

export function parseCardMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (!para.length) return;
    const text = parseInline(para.join(' '));
    blocks.push(text.length === 1 && text[0].t === 'bold' ? { t: 'sub', text: text[0].v } : { t: 'p', text });
    para = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flushPara();
      i += 1;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      blocks.push({ t: h[1].length === 1 ? 'h1' : 'h2', text: parseInline(h[2].trim()) });
      i += 1;
      continue;
    }
    // 表格：標題列 + 分隔列
    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushPara();
      const header = cells(line).map(parseInline);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(cells(lines[i]).map(parseInline));
        i += 1;
      }
      blocks.push({ t: 'table', header, rows });
      continue;
    }
    const m = LIST.exec(line);
    if (m && m[1].length === 0) {
      flushPara();
      const ordered = m[3] !== undefined;
      const items: ListItem[] = [];
      while (i < lines.length) {
        const lm = LIST.exec(lines[i]);
        if (!lm) {
          // 清單項目的續行（縮排的文字）
          if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) {
            const last = items[items.length - 1];
            const target = last.children.length ? last.children[last.children.length - 1] : last;
            target.text.push({ t: 'text', v: ' ' }, ...parseInline(lines[i].trim()));
            i += 1;
            continue;
          }
          break;
        }
        const indent = lm[1].length;
        const item = toItem(lm);
        if (indent === 0) {
          if ((lm[3] !== undefined) !== ordered) break;
          items.push(item);
        } else if (items.length) {
          items[items.length - 1].children.push(item);
        } else {
          items.push(item);
        }
        i += 1;
      }
      blocks.push({ t: 'list', ordered, items });
      continue;
    }
    para.push(line.trim());
    i += 1;
  }
  flushPara();
  return blocks;
}

function toItem(m: RegExpExecArray): ListItem {
  let body = m[4];
  let check = false;
  const box = /^\[( |x|X)\]\s+/.exec(body);
  if (box) {
    check = true;
    body = body.slice(box[0].length);
  }
  return { n: m[3] !== undefined ? Number(m[3]) : null, check, text: parseInline(body), children: [] };
}

/**
 * 把文件裡寫死的網址換成目前網站（origin）；後台網址（/admin…）帶 ?project=，
 * 記錄組、管理者打開時直接進到這個專案（同後台「系統」→ 記錄組密碼的網址）。
 */
export function localizeUrl(url: string, origin: string, projectId: string | null): string {
  if (!url.startsWith(DOC_ORIGIN)) return url;
  const rest = url.slice(DOC_ORIGIN.length) || '/';
  const [path, query = ''] = rest.split('?');
  const q = new URLSearchParams(query);
  if (projectId && /^\/admin(\/|$)/.test(path) && !q.has('project')) q.set('project', projectId);
  const qs = q.toString();
  return `${origin.replace(/\/$/, '')}${path}${qs ? `?${qs}` : ''}`;
}

/** 把網址換成目前網站（只換 `程式碼` 裡的網址） */
export function localizeBlocks(blocks: Block[], origin: string, projectId: string | null): Block[] {
  const inl = (xs: Inline[]): Inline[] =>
    xs.map((x) =>
      x.t === 'code' ? { ...x, v: localizeUrl(x.v, origin, projectId) } : x.t === 'bold' ? { ...x, v: inl(x.v) } : x,
    );
  const item = (it: ListItem): ListItem => ({ ...it, text: inl(it.text), children: it.children.map(item) });
  return blocks.map((b) => {
    switch (b.t) {
      case 'list':
        return { ...b, items: b.items.map(item) };
      case 'table':
        return { ...b, header: b.header.map(inl), rows: b.rows.map((r) => r.map(inl)) };
      default:
        return { ...b, text: inl(b.text) };
    }
  });
}

/** 字級最小縮到原本的幾倍（再小就看不清楚） */
export const MIN_SCALE = 0.6;

/**
 * 一頁放不下時縮小字級：heights 是用目前比例（scales，沒有 = 1）量到的高度。
 * 縮小後換行也會變少，所以每次只縮到剛好（最多 0.98 倍），量了再縮，幾次就收斂。
 * 回傳新的比例；都放得下（或已經最小）回傳 null。
 */
export function fitScales(
  heights: Record<string, number>,
  scales: Record<string, number>,
  pageHeight: number,
): Record<string, number> | null {
  const next = { ...scales };
  let changed = false;
  for (const [id, h] of Object.entries(heights)) {
    const cur = scales[id] ?? 1;
    if (h > pageHeight && cur > MIN_SCALE) {
      next[id] = Math.max(MIN_SCALE, cur * Math.min(0.98, pageHeight / h));
      changed = true;
    }
  }
  return changed ? next : null;
}

/** 純文字（測試、標題用） */
export function inlineText(xs: Inline[]): string {
  return xs
    .map((x) => (x.t === 'text' || x.t === 'code' ? x.v : x.t === 'bold' ? inlineText(x.v) : '＿'.repeat(x.n)))
    .join('');
}
