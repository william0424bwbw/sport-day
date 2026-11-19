// 上傳前先在手機上縮小照片：長邊最多 1600px、JPEG，保持在 MAX_PHOTO_BYTES 以內（成績單上的字仍看得清楚）。
import { MAX_PHOTO_BYTES } from '@shared/resultTypes';

const MAX_SIDE = 1600;

async function loadImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      // 依 EXIF 轉正（手機直拍的照片）
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // 有些瀏覽器不支援選項，改用 <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** 縮小成 JPEG；看不懂的檔案丟出錯誤 */
export async function shrinkPhoto(file: Blob, maxSide = MAX_SIDE): Promise<Blob> {
  let img;
  try {
    img = await loadImage(file);
  } catch {
    throw new Error('讀不到這張照片，請改用 JPG 或 PNG');
  }
  try {
    let side = maxSide;
    for (const quality of [0.75, 0.6, 0.5, 0.5, 0.45]) {
      const scale = Math.min(1, side / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
      const blob = await toBlob(canvas, quality);
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
      side = Math.round(side * 0.8);
    }
  } finally {
    img.close();
  }
  throw new Error('照片太大，無法縮小到 1.5 MB 以內');
}
