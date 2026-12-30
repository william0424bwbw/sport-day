// 一份表格會印成幾張紙：一塊一塊往下放，放不下就換下一張（每塊不拆開，同 break-inside: avoid），每張都重複抬頭。

/** head：抬頭高、blocks：每一塊的高、page：一張紙能放的高（同一個單位） */
export function countSheets(head: number, blocks: number[], page: number): number {
  const room = page - head;
  if (room <= 0) return Math.max(1, Math.ceil((head + blocks.reduce((n, b) => n + b, 0)) / page));
  let sheets = 1;
  let used = 0;
  for (const b of blocks) {
    if (used > 0 && used + b > room) {
      sheets++;
      used = 0;
    }
    if (b > room) {
      // 一塊就超過一張：會被拆開接到後面
      const more = Math.ceil(b / room) - 1;
      sheets += more;
      used = b - more * room;
    } else used += b;
  }
  return sheets;
}
