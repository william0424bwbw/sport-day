// 把畫面上的一個區塊存成 PNG 圖片。
// 手機支援「分享檔案」時直接打開分享選單（可以存到相簿、傳 LINE）；不支援時下載檔案。
//
// 手機（尤其 iPhone Safari）一張圖最多約 1,600 萬像素，超過會把網頁記憶體用光而當掉。
// 所以：有分頁（PrintPages 的 data-image-page）時一頁存一張；沒有分頁的長內容依 A4 比例切成好幾張；
// 每張的解析度都算過，不超過上限；一張一張依序產生，不同時佔用記憶體。
import { toBlob } from 'html-to-image';

/** 一張圖最多幾個像素（iOS Safari 上限 16,777,216，留一點空間） */
export const MAX_IMAGE_PIXELS = 16_000_000;

/** 解析度倍率：想要的倍率，但寬×高×倍率² 不超過上限 */
export function imagePixelRatio(width: number, height: number, preferred: number): number {
  if (width <= 0 || height <= 0) return preferred;
  const fit = Math.sqrt(MAX_IMAGE_PIXELS / (width * height));
  return Math.max(0.5, Math.min(preferred, fit));
}

/** 長內容切成幾段：每段高度（CSS px）＝寬度 × 頁面長寬比；回傳每段的起點 */
export function sliceOffsets(totalHeight: number, sliceHeight: number): number[] {
  if (sliceHeight <= 0 || totalHeight <= sliceHeight + 1) return [0];
  const out: number[] = [];
  for (let y = 0; y < totalHeight - 1; y += sliceHeight) out.push(y);
  return out;
}

/** 檔名：只有一張時用原名；多張時加 -1、-2… */
export function imageFileNames(fileName: string, count: number): string[] {
  if (count <= 1) return [fileName];
  const base = fileName.replace(/\.png$/i, '');
  const width = String(count).length;
  return Array.from({ length: count }, (_, i) => `${base}-${String(i + 1).padStart(width, '0')}.png`);
}

const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

async function renderBlob(node: HTMLElement, opts: { width: number; height: number; pixelRatio: number; style?: Partial<CSSStyleDeclaration> }) {
  const blob = await toBlob(node, { backgroundColor: '#ffffff', cacheBust: true, ...opts });
  if (!blob) throw new Error('無法產生圖片');
  return blob;
}

/** 產生圖片（可能多張）；不分享、不下載 */
export async function nodeToImages(node: HTMLElement, fileName: string, opts: { landscape?: boolean } = {}): Promise<File[]> {
  // 字型要先載好，不然圖片裡的中文可能是替代字型
  await document.fonts?.ready;
  const preferred = isTouch() ? 1.5 : 2;
  const blobs: Blob[] = [];
  const pages = Array.from(node.querySelectorAll<HTMLElement>('[data-image-page]'));

  if (pages.length > 1) {
    // 一頁一張：暫時只留下這一頁，拍整個外框（含紙張邊界）
    const saved = pages.map((p) => [p.style.display, p.style.marginBottom] as const);
    try {
      for (let i = 0; i < pages.length; i++) {
        pages.forEach((p, j) => {
          p.style.display = j === i ? '' : 'none';
          p.style.marginBottom = '0';
        });
        const w = node.scrollWidth;
        const h = node.scrollHeight;
        blobs.push(await renderBlob(node, { width: w, height: h, pixelRatio: imagePixelRatio(w, h, preferred) }));
      }
    } finally {
      pages.forEach((p, j) => {
        p.style.display = saved[j][0];
        p.style.marginBottom = saved[j][1];
      });
    }
  } else {
    // 沒有分頁：太長時依 A4 比例切段
    const w = node.scrollWidth;
    const total = node.scrollHeight;
    const sliceH = Math.round(w * (opts.landscape ? 210 / 297 : 297 / 210));
    const offsets = total * w * preferred * preferred > MAX_IMAGE_PIXELS ? sliceOffsets(total, sliceH) : [0];
    for (const y of offsets) {
      const h = offsets.length === 1 ? total : Math.min(sliceH, total - y);
      blobs.push(
        await renderBlob(node, {
          width: w,
          height: h,
          pixelRatio: imagePixelRatio(w, h, preferred),
          ...(offsets.length > 1 ? { style: { transform: `translateY(-${y}px)` } } : {}),
        }),
      );
    }
  }

  const names = imageFileNames(fileName, blobs.length);
  return blobs.map((b, i) => new File([b], names[i], { type: 'image/png' }));
}

/** 產生圖片並存起來；回傳 'shared'（開了分享選單）、'downloaded'（下載）或 'cancelled'（使用者關掉分享選單） */
export async function saveNodeAsImage(
  node: HTMLElement,
  fileName: string,
  opts: { landscape?: boolean } = {},
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const files = await nodeToImages(node, fileName, opts);

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  // 只在手機（觸控）上用分享選單；電腦直接下載比較直覺
  if (isTouch() && nav.canShare?.({ files })) {
    try {
      await nav.share({ files, title: fileName.replace(/\.png$/i, '') });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
      // 分享失敗時改用下載
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    // 連續下載多個檔案時稍等一下，瀏覽器才不會擋
    if (files.length > 1) await new Promise((r) => setTimeout(r, 300));
  }
  return 'downloaded';
}
