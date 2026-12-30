import { describe, expect, it } from 'vitest';
import { countSheets } from './a4Sheets';

describe('一份印成幾張', () => {
  it('放得下 = 1 張；沒有內容也是 1 張', () => {
    expect(countSheets(10, [80, 100], 190)).toBe(1);
    expect(countSheets(10, [], 190)).toBe(1);
  });
  it('一塊不拆開：放不下就整塊換下一張，每張都扣掉抬頭', () => {
    // 總高 10 + 330 = 340，除以 190 只有 2 張；但一張只放得下一塊 → 3 張
    expect(countSheets(10, [110, 110, 110], 190)).toBe(3);
  });
  it('一塊就超過一張：拆開接下去', () => {
    expect(countSheets(10, [200, 100], 190)).toBe(2);
    expect(countSheets(10, [50, 200], 190)).toBe(3);
  });
});
