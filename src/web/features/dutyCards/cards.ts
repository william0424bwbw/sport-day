// 當天操作卡（記錄組、司令台、競賽組）＋練習場演練指引（P13）：內容直接讀 docs/guide/card-*.md（單一來源，改 md 就會改列印）。
import commandMd from '../../../../docs/guide/card-command.md?raw';
import competitionMd from '../../../../docs/guide/card-competition.md?raw';
import practiceMd from '../../../../docs/guide/card-practice.md?raw';
import recorderMd from '../../../../docs/guide/card-recorder.md?raw';
import { parseCardMarkdown, type Block } from './cardMarkdown';

export const DUTY_CARDS = [
  /** path：卡片頂端印的網址（記錄組帶 ?project=，見 cardUrl） */
  { id: 'recorder', label: '記錄組', path: '/admin/record', md: recorderMd },
  { id: 'command', label: '司令台', path: '/', md: commandMd },
  { id: 'competition', label: '競賽組', path: '/admin', md: competitionMd },
  { id: 'practice', label: '練習場演練', path: '/admin/settings', md: practiceMd },
] as const;

export type DutyCardId = (typeof DUTY_CARDS)[number]['id'];
export type DutyCardChoice = DutyCardId | 'all';

export const isDutyCardChoice = (v: string): v is DutyCardChoice =>
  v === 'all' || DUTY_CARDS.some((c) => c.id === v);

const parsed = new Map<DutyCardId, Block[]>();
/** 解析過的內容（快取，md 不會在執行中改變） */
export function cardBlocks(id: DutyCardId): Block[] {
  let b = parsed.get(id);
  if (!b) {
    b = parseCardMarkdown(DUTY_CARDS.find((c) => c.id === id)!.md);
    parsed.set(id, b);
  }
  return b;
}

/** 卡片頂端的網址：後台網址帶 ?project=（同 RecordPasswordCard 的 record-url） */
export function cardUrl(id: DutyCardId, origin: string, projectId: string): string {
  const path = DUTY_CARDS.find((c) => c.id === id)!.path;
  if (path === '/') return origin;
  return `${origin}${path}?project=${encodeURIComponent(projectId)}`;
}
