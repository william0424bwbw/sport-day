// 成績旁邊的標示（成績公告、頒獎・司令台共用）：破／平大會紀錄、逼近／接近紀錄、激戰。
import { CLOSE_LABEL, NEAR_LABELS, RECORD_LABELS, type NearLevel, type RecordResult } from '@shared/meetRecords';
import { cn } from '../../ui/cn';

const BADGE = 'ml-1 inline-block rounded px-1 text-[11px] font-bold whitespace-nowrap align-middle';

export function MarkBadges({ record, near, close }: { record?: RecordResult; near?: NearLevel; close?: boolean }) {
  return (
    <>
      {record && (
        <span className={cn(BADGE, record === 'break' ? 'bg-rose-600 text-white' : 'bg-rose-100 text-rose-800')} data-testid="record-badge">
          {record === 'break' ? '🏆 ' : '🔥 '}
          {RECORD_LABELS[record]}
        </span>
      )}
      {near && (
        <span className={cn(BADGE, near === 'tight' ? 'bg-amber-400 text-amber-950' : 'bg-amber-100 text-amber-900')} data-testid="near-badge">
          {near === 'tight' ? '⭐ ' : '✨ '}
          {NEAR_LABELS[near]}
        </span>
      )}
      {close && (
        <span className={cn(BADGE, 'bg-sky-100 text-sky-900')} data-testid="close-badge">
          ⚡ {CLOSE_LABEL}
        </span>
      )}
    </>
  );
}

/** 每一項最下面：大會紀錄那一行 */
export function RecordFooter({ line }: { line: string | null | undefined }) {
  if (!line) return null;
  return (
    <p className="border-t border-slate-100 bg-rose-50/60 px-3 py-1.5 text-xs font-semibold text-rose-900" data-testid="record-footer">
      {line}
    </p>
  );
}
