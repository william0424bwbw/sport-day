// 把畫面上的一個區塊存成 PNG 圖片。
// 手機支援「分享檔案」時直接打開分享選單（可以存到相簿、傳 LINE）；不支援時下載檔案。
import { toBlob } from 'html-to-image';

/** 產生圖片；回傳 'shared'（開了分享選單）、'downloaded'（下載）或 'cancelled'（使用者關掉分享選單） */
export async function saveNodeAsImage(node: HTMLElement, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  // 字型要先載好，不然圖片裡的中文可能是替代字型
  await document.fonts?.ready;
  const blob = await toBlob(node, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true });
  if (!blob) throw new Error('無法產生圖片');
  const file = new File([blob], fileName, { type: 'image/png' });

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  // 只在手機（觸控）上用分享選單；電腦直接下載比較直覺
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: fileName.replace(/\.png$/, '') });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
      // 分享失敗時改用下載
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
