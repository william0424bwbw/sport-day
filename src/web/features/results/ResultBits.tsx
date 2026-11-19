// 成績登錄頁、管理者「成績」分頁共用的小元件：狀態標籤、照片縮圖、看大圖。
import { ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchPhotoBlob, type Auth } from '../../services/api';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { Modal } from '../../ui/Modal';
import type { UnitProgress } from './resultData';

/** 狀態小標籤：未登錄／輸入中（N/M 有成績）／已公布 */
export function ProgressChip({ progress, className }: { progress: UnitProgress; className?: string }) {
  const { state, filled, total } = progress;
  return (
    <span
      data-testid="unit-status"
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap',
        state === 'published' ? 'bg-emerald-100 text-emerald-800' : state === 'typing' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500',
        className,
      )}
    >
      {state === 'published' ? '已公布' : state === 'typing' ? (total ? `輸入中（${filled}/${total} 有成績）` : '輸入中（只有照片）') : '未登錄'}
    </span>
  );
}

/** 照片縮圖（未公布的照片要帶密碼讀，所以用 blob 網址；離開畫面時釋放） */
export function PhotoThumb({ photoId, auth, onOpen, className }: { photoId: string; auth: Auth; onOpen?: (url: string) => void; className?: string }) {
  const projectId = useSession((s) => s.projectId);
  const [state, setState] = useState<{ id: string; url: string | null; failed: boolean }>({ id: photoId, url: null, failed: false });
  const admin = auth.admin ?? '';
  const record = auth.record ?? '';
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetchPhotoBlob(projectId, photoId, { admin: admin || undefined, record: record || undefined })
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ id: photoId, url: objectUrl, failed: false });
      })
      .catch(() => {
        if (alive) setState({ id: photoId, url: null, failed: true });
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, photoId, admin, record]);
  const url = state.id === photoId ? state.url : null;
  const failed = state.id === photoId && state.failed;
  return (
    <button
      type="button"
      onClick={() => url && onOpen?.(url)}
      disabled={!url}
      aria-label="看大圖"
      title="看大圖"
      data-testid="photo-thumb"
      className={cn(
        'flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 hover:ring-2 hover:ring-blue-400',
        className,
      )}
    >
      {url ? (
        <img src={url} alt="蓋章成績單照片" className="size-full object-cover" />
      ) : failed ? (
        <ImageOff className="size-5 text-slate-400" aria-hidden />
      ) : (
        <span className="text-xs text-slate-400">載入中</span>
      )}
    </button>
  );
}

/** 看大圖（成績單照片、場地地圖共用）；caption = 圖片下方的說明 */
export function PhotoViewer({ url, title, onClose, caption }: { url: string | null; title: string; onClose: () => void; caption?: string }) {
  return (
    <Modal open={url !== null} onClose={onClose} title={title} variant="fullscreen" width="2xl">
      {url && (
        <div className="space-y-2" data-testid="photo-viewer">
          {caption && (
            <p className="text-center text-base font-bold text-slate-800" data-testid="photo-viewer-caption">
              {caption}
            </p>
          )}
          <img src={url} alt={caption || title} className="mx-auto max-h-[75vh] w-auto max-w-full rounded-lg border border-slate-200" />
          <p className="text-center text-xs text-slate-500">
            <a href={url} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">
              在新分頁打開（可以放大）
            </a>
          </p>
        </div>
      )}
    </Modal>
  );
}
