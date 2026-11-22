// 道次表附件：圖片在 canvas 上縮小並轉成 JPEG，PDF 原檔；再上傳到 R2（docs/attachments-r2.md），
// 賽程裡只存 { name, type, key }。舊資料的 dataUrl（base64）照常能看。
import { newAttachmentId, PDF_UPLOAD_MAX_BYTES } from '@shared/attachments';
import type { Attachment } from '@shared/types';
import { ApiError } from '../../services/api';

/** 圖片長邊上限（與舊版相同） */
export const IMAGE_MAX_DIM = 1280;
/** JPEG 品質（與舊版相同） */
export const JPEG_QUALITY = 0.78;
/** PDF 大小上限（存在 R2；Worker 的上限是 10 MB，見 shared/attachments.ts） */
export const PDF_MAX_BYTES = PDF_UPLOAD_MAX_BYTES;

/** 等比例縮小到長邊不超過 maxDim（不放大） */
export function fitWithin(width: number, height: number, maxDim = IMAGE_MAX_DIM): { width: number; height: number } {
  if (width <= maxDim && height <= maxDim) return { width, height };
  if (width > height) return { width: maxDim, height: Math.round((height * maxDim) / width) };
  return { width: Math.round((width * maxDim) / height), height: maxDim };
}

export type FileKind = 'image' | 'pdf' | null;

/** 判斷檔案類型（有些手機的 PDF 沒有 MIME type，改看副檔名） */
export function fileKind(file: { type: string; name: string }): FileKind {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf';
  if (file.type.startsWith('image/')) return 'image';
  return null;
}

/** 相機拍照的檔名常是「image.jpg」，補上時間讓清單好辨認 */
export function attachmentName(name: string, now = new Date()): string {
  if (name && !/^image\.(jpe?g|png|heic)$/i.test(name)) return name;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `拍照 ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.jpg`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取圖片'));
    img.src = src;
  });
}

/** 壓縮圖片：長邊 1280px、JPEG 0.78 */
async function compressImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器不支援圖片壓縮');
    // JPEG 沒有透明：先鋪白底，避免 PNG 透明處變黑
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('圖片壓縮失敗'))), 'image/jpeg', JPEG_QUALITY),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 上傳一個檔案（附件 id、內容、檔名），回傳 R2 的 key；由呼叫端帶入（專案、管理者密碼） */
export type UploadFn = (attId: string, blob: Blob, name: string) => Promise<string>;

export type ReadResult = { ok: true; attachment: Attachment } | { ok: false; error: string };

/** 上傳失敗的說明：斷線時講清楚「沒有上傳」，請連線後再試 */
export function uploadErrorMessage(err: unknown, name: string): string {
  if (err instanceof ApiError && err.status === 0) return `附件沒有上傳：${name}（${err.message}）。請確認網路後再選一次檔案`;
  if (err instanceof ApiError && err.status === 401) return `需要管理者密碼才能上傳附件：${name}`;
  const detail = err instanceof Error && err.message ? `（${err.message}）` : '';
  return `附件上傳失敗：${name}${detail}`;
}

/** 讀取一個檔案（圖片先壓縮）並上傳到雲端；不支援、過大或上傳失敗時回傳錯誤訊息 */
export async function fileToAttachment(file: File, upload: UploadFn): Promise<ReadResult> {
  const kind = fileKind(file);
  let blob: Blob;
  let name: string;
  try {
    if (kind === 'pdf') {
      if (file.size > PDF_MAX_BYTES) {
        return { ok: false, error: `PDF 檔案超過 ${PDF_MAX_BYTES / 1024 / 1024}MB，建議轉為圖片或壓縮後上傳：${file.name}` };
      }
      // 有些手機的 PDF 沒有 MIME type：補上，伺服器也會再依內容檢查
      blob = file.type === 'application/pdf' ? file : new Blob([file], { type: 'application/pdf' });
      name = file.name;
    } else if (kind === 'image') {
      blob = await compressImage(file);
      name = attachmentName(file.name);
    } else {
      return { ok: false, error: `不支援的檔案類型（只接受圖片或 PDF）：${file.name}` };
    }
  } catch {
    return { ok: false, error: `無法讀取檔案：${file.name}` };
  }
  try {
    const key = await upload(newAttachmentId(), blob, name);
    return { ok: true, attachment: { name, type: kind, key } };
  } catch (err) {
    return { ok: false, error: uploadErrorMessage(err, name) };
  }
}
