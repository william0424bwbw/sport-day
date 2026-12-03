// 待辦小圓點（2026-12-02 使用者要求：待辦清單容易忘記，像 Messenger 聊天頭像一樣每一頁都看得到）。
// 圓裡寫組別的簡稱（管理組「管」、公告組（司令台）「司」），紅底白字是還沒做的件數。
// 內容 = 賽前準備的各組待辦（prep_todos），也包含依賽程自動列出的「印好檢錄表」（2026-12-03 使用者要求：
// 賽前準備的待辦都要能從小圓點點出來看；自動檢查仍在賽前準備頁）。
// 管理組看得到每一組（往下滑依組別排）；各組只看自己這一組。自己加的依加入時間排（先加的在前），
// 自動列出的列印項目接在後面、依賽程時間。
// 純函式；畫面在 web/components/common/TodoBubble.tsx。
import { ADMIN_ACTOR, ADMIN_GROUP_NAME, groupOfTodo, type PrepActor, type PrepGroup, type PrepTodo } from './prepTodos';

/** 組別簡稱：名稱有括號時用括號裡的第一個字（公告組（司令台）→ 司），否則用第一個字（管理組 → 管） */
export function groupAbbr(name: string): string {
  const inner = name.match(/[（(]\s*([^）)\s])/);
  if (inner) return inner[1];
  return [...name.trim()][0] ?? '?';
}

/** 毛筆字體：kai = 衡山毛筆楷書、gyosho = 衡山毛筆行書（public/fonts/，見 web/index.css） */
export type BubbleFont = 'kai' | 'gyosho';

export interface BubbleLook {
  /** 圓的底色 */
  color: string;
  font: BubbleFont;
}

/**
 * 每一組的顏色與字體（2026-12-03 使用者選：每組不同顏色；管、競、司用楷書，記、成用行書）。
 * 依簡稱對應；其他學校自訂的組別依順序用備用顏色、楷書。紅色留給紅點，不當底色。
 */
const BUBBLE_LOOKS: Record<string, BubbleLook> = {
  管: { color: '#020617', font: 'kai' },
  競: { color: '#2563eb', font: 'kai' },
  記: { color: '#059669', font: 'gyosho' },
  成: { color: '#c2410c', font: 'gyosho' },
  司: { color: '#7c3aed', font: 'kai' },
};
const SPARE_COLORS = ['#0e7490', '#be185d', '#4d7c0f', '#a16207', '#475569'];

/** 這個簡稱的顏色與字體（沒有指定的依字碼選備用顏色：同一個字在每台裝置、每個畫面都同色） */
export function bubbleLook(abbr: string): BubbleLook {
  return BUBBLE_LOOKS[abbr] ?? { color: SPARE_COLORS[(abbr.codePointAt(0) ?? 0) % SPARE_COLORS.length], font: 'kai' };
}

export interface BubbleSection {
  /** admin = 管理組；其他 = 組別 id */
  key: string;
  groupId: string | null;
  name: string;
  abbr: string;
  /** 還沒做的：自己加的（依加入時間，先加的在前） */
  pending: PrepTodo[];
  /** 還沒做的：依賽程自動列出的列印項目（依賽程時間） */
  printing: PrepTodo[];
  /** 做完的（最近做完的在前） */
  done: PrepTodo[];
}

/** 這個人看得到哪幾組：管理者 = 管理組＋每一組；各組 = 自己這一組；只能看（null）= 沒有 */
export function bubbleSections(todos: readonly PrepTodo[], groups: readonly PrepGroup[], who: PrepActor | null): BubbleSection[] {
  if (!who) return [];
  const heads =
    who === ADMIN_ACTOR
      ? [{ key: ADMIN_ACTOR, groupId: null, name: ADMIN_GROUP_NAME }, ...groups.map((g) => ({ key: g.id, groupId: g.id as string | null, name: g.name }))]
      : groups.filter((g) => g.id === who).map((g) => ({ key: g.id, groupId: g.id as string | null, name: g.name }));
  return heads.map((h) => {
    const mine = todos.filter((t) => (groupOfTodo(t, groups) ?? ADMIN_ACTOR) === h.key);
    return {
      ...h,
      abbr: groupAbbr(h.name),
      pending: mine.filter((t) => !t.done && !t.auto).sort((a, b) => a.createdAt - b.createdAt),
      printing: mine.filter((t) => !t.done && t.auto),
      done: mine.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
    };
  });
}

/** 紅點的數字：還沒做的件數 */
export const bubbleCount = (sections: readonly BubbleSection[]) => sections.reduce((n, s) => n + s.pending.length + s.printing.length, 0);

/** 小圓點上寫哪個字：管理者「管」；各組用自己的簡稱 */
export function bubbleAbbr(sections: readonly BubbleSection[], who: PrepActor | null): string {
  if (who === ADMIN_ACTOR) return groupAbbr(ADMIN_GROUP_NAME);
  return sections[0]?.abbr ?? '';
}

/**
 * 要通知的新待辦：這次讀到、上次沒有、還沒做、在自己看得到的組別，而且不是自己加的。
 * prev = null（剛打開，第一次讀到）不通知。
 */
export function newTodosToNotify(prev: readonly PrepTodo[] | null, next: readonly BubbleSection[], who: PrepActor | null): PrepTodo[] {
  if (!prev || !who) return [];
  const seen = new Set(prev.map((t) => t.id));
  return next.flatMap((s) => s.pending.filter((t) => !seen.has(t.id) && t.addedBy !== who));
}
