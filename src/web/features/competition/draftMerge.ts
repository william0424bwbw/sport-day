// 抽籤分組的草稿：輸入到一半時雲端資料進來（剛打開時讀完、別人存了、自己存檔後），
// 不能把整個草稿換掉，不然還沒存的輸入會不見（網路慢時大隊接力只剩最後一格）。
// 做法：和「草稿當初依據的雲端內容」比，自己改過的格子保留，沒改過的換成雲端的新內容。
import type { BigRelayGrade } from '@shared/competition';

/** 抽籤結果：一格一格合併 */
export function mergeCodes(
  base: Record<string, string>,
  draft: Record<string, string>,
  incoming: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = { ...incoming };
  for (const id of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    const mine = draft[id] ?? '';
    if (mine === (base[id] ?? '')) continue; // 沒改過：用雲端的
    if (mine) out[id] = mine;
    else delete out[id]; // 自己清空的格子維持清空
  }
  return out;
}

/** 大隊接力：人數、各班棒子、號碼衣分開合併 */
export function mergeRelay(base: BigRelayGrade, draft: BigRelayGrade, incoming: BigRelayGrade): BigRelayGrade {
  const count = draft.count !== base.count ? draft.count : incoming.count;
  const colors: BigRelayGrade['colors'] = {};
  const classes = new Set([...Object.keys(base.colors), ...Object.keys(draft.colors), ...Object.keys(incoming.colors)]);
  for (const c of classes) {
    const pick = (k: 'baton' | 'bib') => {
      const mine = draft.colors[c]?.[k] ?? '';
      return mine !== (base.colors[c]?.[k] ?? '') ? mine : (incoming.colors[c]?.[k] ?? '');
    };
    const baton = pick('baton');
    const bib = pick('bib');
    if (baton || bib) colors[c] = { baton, bib };
  }
  return { count, colors };
}
