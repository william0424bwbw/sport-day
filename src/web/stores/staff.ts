// P6 分工：這台裝置在後台的身分（管理者、哪一組）與能做的工作（見 shared/staffJobs.ts）。
// 組別：組別密碼登入（usePrepSession）；舊的紀錄組密碼登入（useRecordSession）= 紀錄組。
// 各組改自己頁面上的設定（例如大隊接力）走 PATCH /api/projects/:id/settings，不經過整份存檔（整份存檔只有管理者）。
import { jobsOfGroup, settingsKeysOf, type StaffJobId } from '@shared/staffJobs';
import { RECORD_GROUP_ID } from '@shared/prepTodos';
import type { ProjectSettings } from '@shared/types';
import { patchProjectSettings } from '../services/api';
import { toast } from '../ui/Toast';
import { usePrepSession } from './prep';
import { useProject } from './project';
import { staffAuth, useRecordSession, verifiedAdminToken } from './results';
import { useSession } from './session';

export interface StaffIdentity {
  admin: boolean;
  /** 用組別密碼登入的組別 id（紀錄組密碼 = record）；管理者或沒登入 = null */
  groupId: string | null;
  /** 這一組負責的工作（管理者 = 全部） */
  jobs: readonly StaffJobId[];
}

const ALL_JOBS: readonly StaffJobId[] = ['roster', 'draw', 'record', 'awards', 'tables'];

function identityFrom(admin: boolean, prepGroup: string | null, recordOk: boolean, settings: ProjectSettings | undefined): StaffIdentity {
  if (admin) return { admin: true, groupId: null, jobs: ALL_JOBS };
  const groupId = prepGroup ?? (recordOk ? RECORD_GROUP_ID : null);
  return { admin: false, groupId, jobs: jobsOfGroup(settings, groupId) };
}

/** 目前的身分（不是 hook；store 和事件處理用） */
export function staffIdentity(): StaffIdentity {
  const p = usePrepSession.getState();
  const r = useRecordSession.getState();
  return identityFrom(Boolean(verifiedAdminToken()), p.verified && p.groupId ? p.groupId : null, r.verified, useProject.getState().settings);
}

/** 目前的身分（hook：登入、分工改變時重新算） */
export function useStaffIdentity(): StaffIdentity {
  const admin = useSession((s) => s.sync.adminVerified && Boolean(s.adminToken));
  const prepGroup = usePrepSession((s) => (s.verified && s.groupId ? s.groupId : null));
  const recordOk = useRecordSession((s) => s.verified);
  const settings = useProject((s) => s.settings);
  return identityFrom(admin, prepGroup, recordOk, settings);
}

/** 能不能做這個工作（hook） */
export function useCanDoJob(job: StaffJobId): boolean {
  return useStaffIdentity().jobs.includes(job);
}

export const canDoJob = (job: StaffJobId): boolean => staffIdentity().jobs.includes(job);

/**
 * 改設定：管理者照原本的方式（整份存檔）；各組只能改分到的工作用到的設定，直接送到雲端。
 * 各組：畫面先改，雲端失敗時改回來並提示。回傳是否送出。
 */
export async function saveSettings(patch: Partial<ProjectSettings>): Promise<boolean> {
  const who = staffIdentity();
  if (who.admin) {
    useProject.getState().updateSettings(patch);
    return true;
  }
  const allowed = settingsKeysOf(who.jobs);
  const keys = Object.keys(patch);
  if (!keys.length) return true;
  if (!keys.every((k) => allowed.has(k))) {
    toast('這個設定只有管理者能改', 'error');
    return false;
  }
  const before: ProjectSettings = useProject.getState().settings ?? {};
  // 畫面先改（不通知同步服務：各組不能整份存檔）
  useProject.setState({ settings: { ...before, ...patch } });
  const body = Object.fromEntries(keys.map((k) => [k, patch[k as keyof ProjectSettings] ?? null]));
  try {
    await patchProjectSettings(useSession.getState().projectId, staffAuth(), body);
    return true;
  } catch (err) {
    // 改回來（只還原這幾個欄位，別的欄位可能已經被雲端更新）
    const now: ProjectSettings = useProject.getState().settings ?? {};
    const restored: ProjectSettings = { ...now };
    for (const k of keys) {
      const key = k as keyof ProjectSettings;
      if (before[key] === undefined) delete restored[key];
      else (restored as Record<string, unknown>)[k] = before[key];
    }
    useProject.setState({ settings: restored });
    toast(err instanceof Error ? err.message : '沒辦法儲存設定', 'error');
    return false;
  }
}
