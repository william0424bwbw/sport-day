import { describe, expect, it } from 'vitest';
import { imageFileNames, imagePixelRatio, MAX_IMAGE_PIXELS, sliceOffsets } from './saveImage';

describe('存成圖片：避免手機一張圖太大當掉', () => {
  it('解析度倍率：小圖照想要的倍率；大圖降到不超過上限', () => {
    expect(imagePixelRatio(800, 1100, 2)).toBe(2);
    const r = imagePixelRatio(1123, 30000, 2);
    expect(1123 * 30000 * r * r).toBeLessThanOrEqual(MAX_IMAGE_PIXELS + 1);
    expect(r).toBeLessThan(2);
  });
  it('一頁 A4 橫式（2 倍）不超過上限', () => {
    const w = 1123 + 76;
    const h = 794 + 76;
    expect(w * h * imagePixelRatio(w, h, 2) ** 2).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
  });
  it('切段：不長就一段；長的依高度切', () => {
    expect(sliceOffsets(1000, 1100)).toEqual([0]);
    expect(sliceOffsets(3000, 1100)).toEqual([0, 1100, 2200]);
  });
  it('檔名：一張用原名，多張加序號', () => {
    expect(imageFileNames('檢錄名單.png', 1)).toEqual(['檢錄名單.png']);
    expect(imageFileNames('檢錄名單.png', 3)).toEqual(['檢錄名單-1.png', '檢錄名單-2.png', '檢錄名單-3.png']);
    expect(imageFileNames('表.png', 12)[0]).toBe('表-01.png');
  });
});
