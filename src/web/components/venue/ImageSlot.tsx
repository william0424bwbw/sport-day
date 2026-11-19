// 一張地圖的上傳欄（管理場地、賽程編輯共用）：縮圖、上傳／更換、刪除（先確認）。
// 上傳、刪除會馬上存到雲端（不用按「儲存」）；圖片先在手機上縮小成長邊 1600px 的 JPEG。
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { ImageTarget } from '../../services/api';
import { useImageUrl, useVenueImages } from '../../stores/venueImages';
import { Button, IconButton } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

export function ImageSlot({
  target,
  label,
  subject,
  viewerTitle,
  viewerCaption,
  empty = '還沒有圖片',
  hint,
  testId,
  className,
}: {
  target: ImageTarget;
  /** 例「場地地圖」 */
  label: string;
  /** 例「田徑場」「100M 決賽」（提示文字用） */
  subject: string;
  viewerTitle: string;
  viewerCaption: string;
  /** 還沒有圖片時框裡的文字 */
  empty?: ReactNode;
  /** 標題右邊的說明 */
  hint?: ReactNode;
  testId: string;
  className?: string;
}) {
  const url = useImageUrl(target);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await useVenueImages.getState().upload(target, file);
      toast(`已上傳「${subject}」的${label}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '上傳失敗', 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `刪除${label}？`,
      message: `確定要刪除「${subject}」的${label}嗎？`,
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await useVenueImages.getState().remove(target);
      toast(`已刪除「${subject}」的${label}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '刪除失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn('min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2', className)} data-testid={testId}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold text-slate-600">{label}</span>
        {hint && <span className="min-w-0 text-right text-xs text-slate-400">{hint}</span>}
      </div>
      {url ? (
        <button
          type="button"
          className="block aspect-[4/3] w-full overflow-hidden rounded-md border border-slate-200 bg-white hover:ring-2 hover:ring-blue-400"
          onClick={() => useVenueImages.getState().openMap(target, viewerTitle, viewerCaption)}
          aria-label={`看${subject}的${label}`}
        >
          <img src={url} alt={`${subject}的${label}`} className="size-full object-contain" data-testid="image-slot-thumb" />
        </button>
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center rounded-md border border-dashed border-slate-300 bg-white px-2 text-center text-xs text-slate-400">
          {empty}
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={`上傳${subject}的${label}`}
        data-testid="image-slot-input"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <div className="mt-1.5 flex gap-1">
        <Button
          size="sm"
          className="min-h-10 flex-1"
          disabled={busy}
          icon={url ? <RefreshCw className="size-3.5" /> : <ImagePlus className="size-3.5" />}
          onClick={() => input.current?.click()}
        >
          {busy ? '處理中…' : url ? '更換' : '上傳'}
        </Button>
        {url && (
          <IconButton label={`刪除${subject}的${label}`} className="size-10 shrink-0 hover:text-rose-600" disabled={busy} onClick={() => void remove()}>
            <Trash2 className="size-4" />
          </IconButton>
        )}
      </div>
    </div>
  );
}
