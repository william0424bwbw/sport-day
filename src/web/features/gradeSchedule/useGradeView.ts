// 年級賽程的選擇狀態（受眾、範圍、電腦版畫面），記在這台裝置上，下次打開維持上次的選擇
import { create } from 'zustand';
import { ALL_RANGE } from '@shared/gradeSchedule';
import { KEYS, readString, writeString } from '../../services/storage';

export type DesktopView = 'grid' | 'grade';

interface GradeViewState {
  /** 選的受眾 id（null = 還沒選） */
  audienceId: string | null;
  range: string;
  desktopView: DesktopView;
  setAudience(id: string | null): void;
  setRange(range: string): void;
  setDesktopView(view: DesktopView): void;
}

export const useGradeView = create<GradeViewState>((set) => ({
  audienceId: readString(KEYS.gradeAudience),
  range: readString(KEYS.gradeRange) ?? ALL_RANGE,
  desktopView: readString(KEYS.desktopView) === 'grade' ? 'grade' : 'grid',
  setAudience: (audienceId) => {
    writeString(KEYS.gradeAudience, audienceId);
    set({ audienceId });
  },
  setRange: (range) => {
    writeString(KEYS.gradeRange, range);
    set({ range });
  },
  setDesktopView: (desktopView) => {
    writeString(KEYS.desktopView, desktopView);
    set({ desktopView });
  },
}));
