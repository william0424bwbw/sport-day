// 賽前準備：讀自動檢查需要的資料，回傳每一項的狀態（檢查邏輯在 checklist.ts），也讀各組待辦。
// 「賽前準備」頁和「班級」頁最上面的一行摘要共用。
// 名單、抽籤、成績用共用的 store；記錄組密碼狀態、版本紀錄、雲端資料檢查只有管理者讀得到，另外讀。
// 記錄組打開：用記錄組密碼讀名單、成績；能登入就代表記錄組密碼已經設定。
// 各組（組別密碼）打開：名單、抽籤、成績用一般人的讀法；管理者才讀得到的項目顯示「只有管理者看得到」。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isPracticeId } from '@shared/practice';
import type { IntegrityIssue } from '@shared/types';
import { fetchIntegrityIssues, fetchSnapshots, getRecordPasswordMeta, type Auth } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { usePrepSession, usePrepTodos } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useRecordSession, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { checkInSheets } from '@shared/sheets';
import { prepGroupsOf, type PrepTodo } from '@shared/prepTodos';
import { useSheetInput } from '../results/sheetData';
import { buildChecklist, type CheckItem, type SnapshotLike } from './checklist';
import { withCheckInTodos } from './prep';

export type PrepViewer = 'admin' | 'group' | 'recorder';

export interface PrepChecklist {
  items: CheckItem[];
  viewer: PrepViewer;
  /** 正在重新讀取 */
  busy: boolean;
  /** 重新讀取全部（「重新檢查」按鈕） */
  reload: () => void;
}

/** 誰在看賽前準備：管理者 → 組別密碼 → 記錄組密碼；都沒有 = null */
export function usePrepViewer(): PrepViewer | null {
  const admin = useSession((s) => s.sync.adminVerified && Boolean(s.adminToken));
  const group = usePrepSession((s) => s.verified && Boolean(s.groupId));
  const recorder = useRecordSession((s) => s.verified && Boolean(s.password));
  return admin ? 'admin' : group ? 'group' : recorder ? 'recorder' : null;
}

/** 沒有管理者密碼、組別密碼、記錄組密碼時回傳 null */
export function usePrepChecklist(): PrepChecklist | null {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  const recordPassword = useRecordSession((s) => s.password);
  const viewer = usePrepViewer();
  const projectId = useSession((s) => s.projectId);
  const venues = useProject((s) => s.venues);
  const days = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const rosterLoaded = useRoster((s) => s.loaded);
  const entries = useRoster((s) => s.entries);
  const drawsLoaded = useDraws((s) => s.loaded);
  const codes = useDraws((s) => s.codes);
  const resultsLoaded = useResults((s) => s.loaded);
  const units = useResults((s) => s.units);
  const [passwordSet, setPasswordSet] = useState<boolean | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotLike[] | null>(null);
  const [integrityIssues, setIntegrityIssues] = useState<IntegrityIssue[] | null>(null);
  const [busy, setBusy] = useState(false);
  const cloudVersion = useSession((s) => s.sync.updatedAt);

  /** 雲端資料檢查（賽程指到已刪除的比賽日、場地）；讀不到（離線）時顯示「讀取中」，不當成有問題 */
  const loadIntegrity = useCallback(async () => {
    if (!token) return;
    await fetchIntegrityIssues(projectId, token)
      .then(setIntegrityIssues)
      .catch(() => setIntegrityIssues(null));
  }, [token, projectId]);

  const load = useCallback(
    async (force: boolean) => {
      if (!viewer) return;
      setBusy(true);
      // 管理者帶管理者密碼；記錄組帶記錄組密碼（看得到全名、還沒公布的成績）；各組用一般人的讀法
      const auth: Auth = token ? { admin: token } : viewer === 'recorder' ? { record: recordPassword } : {};
      const tasks: Promise<unknown>[] = [];
      if (force || !useRoster.getState().loaded) tasks.push(useRoster.getState().load(auth));
      if (force || !useDraws.getState().loaded) tasks.push(useDraws.getState().load());
      tasks.push(useResults.getState().load(auth));
      tasks.push(usePrepTodos.getState().load());
      if (token) {
        tasks.push(
          getRecordPasswordMeta(projectId, token)
            .then((m) => setPasswordSet(m.set))
            .catch(() => setPasswordSet(null)),
        );
        tasks.push(
          fetchSnapshots(projectId, token)
            .then(setSnapshots)
            .catch(() => setSnapshots(null)),
        );
        if (force) tasks.push(loadIntegrity());
      }
      await Promise.allSettled(tasks);
      setBusy(false);
    },
    [token, recordPassword, viewer, projectId, loadIntegrity],
  );

  useEffect(() => {
    // 下一個 microtask 才開始讀，避免在 effect 裡同步 setState
    void Promise.resolve().then(() => load(false));
  }, [load]);

  // 雲端資料檢查：打開時讀一次，之後雲端每存一次檔（版本號變了）再讀一次，修好後會自動變成完成
  useEffect(() => {
    void Promise.resolve().then(loadIntegrity);
  }, [loadIntegrity, cloudVersion]);

  const items = useMemo(
    () =>
      buildChecklist({
        now: new Date(),
        practice: isPracticeId(projectId),
        venues,
        days,
        events,
        settings,
        roster: rosterLoaded ? entries : null,
        drawCodes: drawsLoaded ? codes : null,
        results: resultsLoaded ? units : null,
        // 記錄組能登入，就代表記錄組密碼已經設定
        recordPasswordSet: viewer === 'recorder' ? true : passwordSet,
        snapshots,
        integrityIssues,
        viewer: viewer ?? 'admin',
      }),
    [projectId, venues, days, events, settings, rosterLoaded, entries, drawsLoaded, codes, resultsLoaded, units, passwordSet, snapshots, integrityIssues, viewer],
  );

  const reload = useCallback(() => void load(true), [load]);

  if (!viewer) return null;
  return { items, viewer, busy, reload };
}

/** 各組待辦（雲端的）加上依賽程自動列出的項目（每張檢錄表一項，見 prep.ts 的 withCheckInTodos） */
export function usePrepTodoList(): PrepTodo[] {
  const todos = usePrepTodos((s) => s.todos);
  const settings = useProject((s) => s.settings);
  const input = useSheetInput();
  return useMemo(() => withCheckInTodos(todos, checkInSheets(input), prepGroupsOf(settings)), [todos, input, settings]);
}
