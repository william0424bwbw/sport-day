/** 每 n 個一組（兩欄、三欄排版：一組是一列；列印時配合 RepeatHeader 一列一個不切開的區塊） */
export function chunk<T>(list: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
