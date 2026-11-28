// 抽籤展示（投影用）共用的版面元件：深色舞台、提示文字、大按鈕。
import type { ReactNode } from 'react';
import { cn } from '../../ui/cn';

/** 舞台底色（深色、活潑；投影在禮堂後面也看得清楚） */
export function Stage({ children, testId = 'draw-show' }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="min-h-dvh bg-gradient-to-br from-indigo-950 via-violet-900 to-fuchsia-900 px-4 py-6 text-2xl text-white sm:px-10 sm:py-10"
      data-testid={testId}
    >
      <div className="mx-auto max-w-6xl">{children}</div>
    </div>
  );
}

export function Notice({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="pt-24 text-center text-3xl font-bold" data-testid={testId}>
      {children}
    </p>
  );
}

export function ShowButton({
  children,
  icon,
  onClick,
  disabled,
  primary,
  testId,
}: {
  children: ReactNode;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        'inline-flex min-h-16 items-center gap-2 rounded-2xl px-6 text-2xl font-black shadow-lg disabled:opacity-40',
        primary ? 'bg-yellow-400 text-violet-950 hover:bg-yellow-300' : 'bg-white/15 text-white hover:bg-white/25',
      )}
    >
      {icon}
      {children}
    </button>
  );
}
