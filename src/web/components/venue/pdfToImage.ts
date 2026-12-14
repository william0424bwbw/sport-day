// 校園地圖、蓋章成績單可以直接上傳 PDF：在瀏覽器把頁面轉成 PNG（之後照一般圖片縮小、上傳）。
// pdfjs 很大（約 1 MB），只有上傳 PDF 時才載入。
const RENDER_SIDE = 2400;

export const isPdf = (file: Blob) => file.type === 'application/pdf' || (file instanceof File && /\.pdf$/i.test(file.name));

/** PDF 前 maxPages 頁 → 每頁一張 PNG（長邊約 2400px，白底）；讀不到丟出錯誤 */
export async function pdfToImages(file: Blob, maxPages = 1): Promise<Blob[]> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    void task.destroy();
    throw new Error('讀不到這個 PDF，請改用 JPG 或 PNG');
  }
  try {
    const out: Blob[] = [];
    const n = Math.min(doc.numPages, Math.max(1, maxPages));
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_SIDE / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('這個瀏覽器不能轉換 PDF，請改用 JPG 或 PNG');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PDF 轉圖片失敗，請改用 JPG 或 PNG');
      out.push(blob);
    }
    return out;
  } finally {
    void task.destroy();
  }
}

/** PDF 第 1 頁 → PNG */
export const pdfToImage = async (file: Blob): Promise<Blob> => (await pdfToImages(file, 1))[0];

/** 上傳前：PDF 先轉成圖片，其他照原樣 */
export const toMapImage = (file: Blob) => (isPdf(file) ? pdfToImage(file) : Promise.resolve(file));
