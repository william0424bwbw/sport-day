// 年級畫面的選擇狀態（受眾、班級、範圍、模式、電腦版畫面），記在這台裝置上，下次打開維持上次的選擇。
// 網址帶 ?view=results（成績）或 ?view=champion（總錦標）時，以網址為準（公告連結、分享用），電腦版也直接打開年級畫面。
import { create } from 'zustand';
import { ALL_RANGE } from '@shared/gradeSchedule';
import { parseGradeMode, type GradeMode } from '@shared/resultBoard';
import { KEYS, readString, writeString } from '../../services/storage';

export type DesktopView = 'grid' | 'grade';

interface GradeViewState {
  /** 選的受眾 id（null = 還沒選） */
  audienceId: string | null;
  range: string;
  /** 選的班級（三碼，例如 604；null = 不看班級名單） */
  classCode: string | null;
  /** 年級選「裁判」時選的裁判姓名（null = 還沒選） */
  refereeName: string | null;
  /** 賽程、成績、總錦標 */
  mode: GradeMode;
  desktopView: DesktopView;
  setAudience(id: string | null): void;
  setClass(code: string | null): void;
  setReferee(name: string | null): void;
  setRange(range: string): void;
  setMode(mode: GradeMode): void;
  setDesktopView(view: DesktopView): void;
  /** 從公告點進來的成績單位：排在最前面、捲到那裡（不存；看完按「看全部」清掉） */
  focusUnitId: string | null;
  setFocusUnit(id: string | null): void;
}

const urlMode = (): GradeMode | null => {
  try {
    return parseGradeMode(new URLSearchParams(window.location.search).get('view'));
  } catch {
    return null;
  }
};

const initialUrlMode = typeof window === 'undefined' ? null : urlMode();

export const useGradeView = create<GradeViewState>((set) => ({
  audienceId: readString(KEYS.gradeAudience),
  range: readString(KEYS.gradeRange) ?? ALL_RANGE,
  classCode: readString(KEYS.gradeClass),
  refereeName: readString(KEYS.gradeReferee),
  mode: initialUrlMode ?? parseGradeMode(readString(KEYS.gradeMode)) ?? 'schedule',
  desktopView: initialUrlMode && initialUrlMode !== 'schedule' ? 'grade' : readString(KEYS.desktopView) === 'grade' ? 'grade' : 'grid',
  setAudience: (audienceId) => {
    writeString(KEYS.gradeAudience, audienceId);
    set({ audienceId });
  },
  setClass: (classCode) => {
    writeString(KEYS.gradeClass, classCode);
    set({ classCode });
  },
  setReferee: (refereeName) => {
    writeString(KEYS.gradeReferee, refereeName);
    set({ refereeName });
  },
  setRange: (range) => {
    writeString(KEYS.gradeRange, range);
    set({ range });
  },
  focusUnitId: null,
  setFocusUnit: (focusUnitId) => set({ focusUnitId }),
  setMode: (mode) => {
    writeString(KEYS.gradeMode, mode);
    set({ mode });
  },
  setDesktopView: (desktopView) => {
    writeString(KEYS.desktopView, desktopView);
    set({ desktopView });
  },
}));
