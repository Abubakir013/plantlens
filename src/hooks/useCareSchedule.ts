import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { getCareNotifVariants, formatNotifVariant } from '@/i18n/careNotifVariants';

export interface CareTask {
  id: string;
  plantId: string;
  intervalDays: number;
  reminderHour: number;
  reminderMinute: number;
  lastWatered: string | null;
  history: string[];
  enabled: boolean;
  plantName?: string;         // cached name so reschedule works without a plant lookup
  notificationId?: string;    // legacy single ID (kept for migration)
  notificationIds?: string[]; // current: up to 10 scheduled future occurrences
  lastVariantIndex?: number;  // last variant index used to avoid consecutive repeats
}

const STORAGE_KEY = 'plantlens_care_v1';

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/**
 * Returns the first future notification trigger time for a task.
 *
 * Rules (shared between scheduling and the sheet preview):
 * - If due date is in the future → trigger on that day at reminder time.
 * - If due today or overdue → trigger today at reminder time if still ahead,
 *   otherwise tomorrow at reminder time.
 *
 * "now" defaults to new Date() but can be injected for testing.
 */
export function getNextReminderDate(
  task: Pick<CareTask, 'lastWatered' | 'intervalDays' | 'reminderHour' | 'reminderMinute'>,
  now: Date = new Date()
): Date {
  const todayMidnight = new Date(now);
  todayMidnight.setHours(0, 0, 0, 0);

  // Calendar due date (midnight)
  let dueMidnight: Date;
  if (task.lastWatered) {
    dueMidnight = new Date(task.lastWatered);
    dueMidnight.setHours(0, 0, 0, 0);
    dueMidnight.setDate(dueMidnight.getDate() + task.intervalDays);
  } else {
    dueMidnight = new Date(todayMidnight);
  }

  if (dueMidnight > todayMidnight) {
    // Due date is in the future — trigger on that day at reminder time
    const trigger = new Date(dueMidnight);
    trigger.setHours(task.reminderHour, task.reminderMinute, 0, 0);
    return trigger;
  }

  // Due today or overdue — snap to today at reminder time if still ahead
  const todayTrigger = new Date(todayMidnight);
  todayTrigger.setHours(task.reminderHour, task.reminderMinute, 0, 0);
  if (todayTrigger > now) return todayTrigger;

  // Today's time has passed — schedule tomorrow
  const tomorrowTrigger = new Date(todayMidnight);
  tomorrowTrigger.setDate(tomorrowTrigger.getDate() + 1);
  tomorrowTrigger.setHours(task.reminderHour, task.reminderMinute, 0, 0);
  return tomorrowTrigger;
}

export function parseSuggestedInterval(wateringText: string): number {
  if (!wateringText) return 7;
  const match = wateringText.match(/(\d+)/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n >= 1 && n <= 30) return n;
  }
  return 7;
}

export function nextDueDate(task: CareTask): Date {
  if (!task.lastWatered) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const last = new Date(task.lastWatered);
  last.setHours(0, 0, 0, 0);
  last.setDate(last.getDate() + task.intervalDays);
  return last;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function wateredOnDate(task: CareTask, date: Date): boolean {
  const key = dayKey(date);
  return task.history.some((entry) => dayKey(new Date(entry)) === key);
}

export function isDueOnDate(task: CareTask, date: Date): boolean {
  if (!task.enabled) return false;
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const next = nextDueDate(task);
  next.setHours(0, 0, 0, 0);
  if (d < next) return false;
  const diff = Math.round((d.getTime() - next.getTime()) / 86400000);
  return diff % Math.max(1, task.intervalDays) === 0;
}

export function overdueDays(task: CareTask): number {
  const due = nextDueDate(task);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function isWateredToday(task: CareTask): boolean {
  const t = new Date();
  const todayPrefix = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  return task.history.some((entry) => entry.startsWith(todayPrefix));
}

export function hasReminderForPlant(tasks: CareTask[], plantId: string): boolean {
  return tasks.some((t) => t.plantId === plantId);
}

// ─── Notification helpers ─────────────────────────────────────────────────────

async function cancelAllTaskNotifications(task: CareTask): Promise<void> {
  if (task.notificationIds) {
    for (const id of task.notificationIds) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
  }
  if (task.notificationId) {
    await Notifications.cancelScheduledNotificationAsync(task.notificationId).catch(() => {});
  }
}

function pickVariantOrder(count: number, lastIndex: number | undefined): number[] {
  // Shuffle indices 0–9
  const pool = Array.from({ length: 10 }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Ensure first index != last used (avoid back-to-back repeat)
  if (lastIndex !== undefined && pool[0] === lastIndex && pool.length > 1) {
    [pool[0], pool[1]] = [pool[1], pool[0]];
  }
  return pool.slice(0, count);
}

async function scheduleTaskOccurrences(
  task: CareTask,
  plantName: string,
  locale: string,
  totalEnabledTasks: number
): Promise<{ ids: string[]; lastVariantIndex: number }> {
  if (!task.enabled) return { ids: [], lastVariantIndex: task.lastVariantIndex ?? 0 };

  // Keep total pending notifications under iOS's 64-notification limit
  const perTask = Math.min(10, Math.max(1, Math.floor(63 / Math.max(1, totalEnabledTasks))));

  const variants = getCareNotifVariants(locale);
  const order = pickVariantOrder(perTask, task.lastVariantIndex);
  const lastVariantIndex = order[order.length - 1];

  const now = new Date();
  const firstTrigger = getNextReminderDate(task, now);

  const ids: string[] = [];
  for (let i = 0; i < perTask; i++) {
    const triggerDate = new Date(firstTrigger);
    triggerDate.setDate(firstTrigger.getDate() + i * task.intervalDays);
    if (triggerDate <= now) continue; // skip any still-past slot

    const variant = variants[order[i] % variants.length];
    const { title, body } = formatNotifVariant(variant, plantName);

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: { title, body, data: { screen: 'care', taskId: task.id } },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
        },
      });
      ids.push(id);
    } catch (e) {
      console.warn('[Care] scheduleNotificationAsync failed:', e);
    }
  }

  if (__DEV__) {
    console.log('[Care] scheduleTaskOccurrences', {
      plantName, locale, perTask, totalEnabledTasks, scheduled: ids.length,
    });
  }

  return { ids, lastVariantIndex };
}

/** Cancel all existing notifications for each task and schedule fresh 10-occurrence sets. */
async function rescheduleAllTasks(
  currentTasks: CareTask[],
  locale: string
): Promise<CareTask[]> {
  const enabledCount = currentTasks.filter((t) => t.enabled).length;
  return Promise.all(
    currentTasks.map(async (task) => {
      await cancelAllTaskNotifications(task);
      if (!task.enabled || !task.plantName) {
        return { ...task, notificationIds: [], notificationId: undefined };
      }
      const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
        task, task.plantName, locale, enabledCount
      );
      return { ...task, notificationIds: ids, notificationId: undefined, lastVariantIndex };
    })
  );
}

/** Standalone helper: cancel notifications + remove all tasks for a plant from storage.
 *  Used by usePlantCollection.deletePlant so it works without the hook mounted. */
export async function deleteTasksForPlant(plantId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const all: CareTask[] = JSON.parse(raw);
    const toDelete = all.filter((t) => t.plantId === plantId);
    for (const t of toDelete) await cancelAllTaskNotifications(t);
    const remaining = all.filter((t) => t.plantId !== plantId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  } catch (e) {
    console.error('[Care] deleteTasksForPlant error:', e);
  }
}

// ─── Hook ──────────────────────────────────────────────────────────────────────

export function useCareSchedule(locale: string = 'en') {
  const [tasks, setTasks] = useState<CareTask[]>([]);
  const [loading, setLoading] = useState(true);
  const localeRef = useRef(locale);
  useEffect(() => { localeRef.current = locale; }, [locale]);

  // Keep a ref so the AppState callback always sees fresh tasks
  const tasksRef = useRef<CareTask[]>([]);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  const persist = useCallback(async (updated: CareTask[]) => {
    setTasks(updated);
    tasksRef.current = updated;
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(console.error);
  }, []);

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        let parsed: CareTask[] = JSON.parse(raw);

        // 1. Deduplicate: keep one reminder per plantId (merge history, cancel extras)
        const byPlant = new Map<string, CareTask[]>();
        for (const t of parsed) {
          const bucket = byPlant.get(t.plantId) ?? [];
          bucket.push(t);
          byPlant.set(t.plantId, bucket);
        }
        let didMigrate = false;
        const deduped: CareTask[] = [];
        for (const [, group] of byPlant) {
          if (group.length <= 1) { deduped.push(...group); continue; }
          didMigrate = true;
          const winner = group.slice().sort((a, b) => {
            if (!a.lastWatered && !b.lastWatered) return 0;
            if (!a.lastWatered) return 1;
            if (!b.lastWatered) return -1;
            return new Date(b.lastWatered).getTime() - new Date(a.lastWatered).getTime();
          })[0];
          for (const loser of group) {
            if (loser.id !== winner.id) await cancelAllTaskNotifications(loser);
          }
          const allHistory = group.flatMap((t) => t.history);
          const seenDates = new Set<string>();
          const mergedHistory = allHistory.sort().filter((entry) => {
            const prefix = entry.slice(0, 10);
            if (seenDates.has(prefix)) return false;
            seenDates.add(prefix);
            return true;
          });
          deduped.push({ ...winner, history: mergedHistory });
        }
        if (didMigrate) {
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(deduped)).catch(console.error);
        }

        // 2. Orphan cleanup: remove tasks whose plant no longer exists
        const plantRaw = await AsyncStorage.getItem('plantlens_collection_v1');
        const plantMap = new Map<string, string>(); // id → name
        if (plantRaw) {
          (JSON.parse(plantRaw) as Array<{ id: string; name: string }>).forEach((p) =>
            plantMap.set(p.id, p.name)
          );
        }
        const orphans = deduped.filter((t) => !plantMap.has(t.plantId));
        for (const o of orphans) await cancelAllTaskNotifications(o);
        const withoutOrphans = deduped.filter((t) => plantMap.has(t.plantId));

        // 3. Backfill plantName from collection (migration for old tasks that lack it)
        const withNames: CareTask[] = withoutOrphans.map((t) => ({
          ...t,
          plantName: t.plantName ?? plantMap.get(t.plantId) ?? '',
        }));

        // 4. Reschedule all tasks (cancel old IDs, schedule fresh 10 occurrences each)
        const rescheduled = await rescheduleAllTasks(withNames, localeRef.current);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(rescheduled)).catch(console.error);
        setTasks(rescheduled);
        tasksRef.current = rescheduled;
      } catch (err) {
        console.error('[Care] load error:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []); // run once on mount

  // ── Reschedule when app returns to foreground ─────────────────────────────
  const appStateRef = useRef<AppStateStatus>((AppState.currentState ?? 'active') as AppStateStatus);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        const current = tasksRef.current;
        if (current.length === 0) return;
        rescheduleAllTasks(current, localeRef.current)
          .then(async (rescheduled) => {
            await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(rescheduled)).catch(console.error);
            setTasks(rescheduled);
            tasksRef.current = rescheduled;
          })
          .catch(console.error);
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, []);

  // ── Public API ────────────────────────────────────────────────────────────

  const requestPermission = useCallback(async (): Promise<boolean> => {
    const { status } = await Notifications.requestPermissionsAsync();
    return status === 'granted';
  }, []);

  const addTask = useCallback(
    async (
      task: Omit<CareTask, 'id' | 'history' | 'notificationId' | 'notificationIds' | 'lastVariantIndex'>,
      plantName: string
    ): Promise<CareTask> => {
      const id = `care_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const totalEnabled = tasks.filter((t) => t.enabled).length + (task.enabled ? 1 : 0);
      const newTask: CareTask = {
        ...task,
        id,
        history: [],
        plantName,
        notificationIds: [],
        lastVariantIndex: undefined,
      };
      if (task.enabled) {
        const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
          newTask, plantName, localeRef.current, totalEnabled
        );
        newTask.notificationIds = ids;
        newTask.lastVariantIndex = lastVariantIndex;
      }
      await persist([...tasks, newTask]);
      return newTask;
    },
    [tasks, persist]
  );

  const updateTask = useCallback(
    async (taskId: string, updates: Partial<CareTask>, plantName: string) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;
      await cancelAllTaskNotifications(existing);
      const merged: CareTask = { ...existing, ...updates, plantName };
      const totalEnabled = tasks.filter((t) => t.enabled).length;
      const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
        merged, plantName, localeRef.current, totalEnabled
      );
      const updated = tasks.map((t) =>
        t.id === taskId ? { ...merged, notificationIds: ids, lastVariantIndex } : t
      );
      await persist(updated);
    },
    [tasks, persist]
  );

  const markWatered = useCallback(
    async (taskId: string, plantName: string) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;
      await cancelAllTaskNotifications(existing);
      const now = new Date().toISOString();
      const updated: CareTask = {
        ...existing,
        plantName,
        lastWatered: now,
        history: [...existing.history, now],
      };
      const totalEnabled = tasks.filter((t) => t.enabled).length;
      const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
        updated, plantName, localeRef.current, totalEnabled
      );
      await persist(
        tasks.map((t) =>
          t.id === taskId ? { ...updated, notificationIds: ids, lastVariantIndex } : t
        )
      );
    },
    [tasks, persist]
  );

  const revertWatered = useCallback(
    async (
      taskId: string,
      prevLastWatered: string | null,
      prevHistory: string[],
      plantName: string
    ) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;
      await cancelAllTaskNotifications(existing);
      const reverted: CareTask = {
        ...existing,
        plantName,
        lastWatered: prevLastWatered,
        history: prevHistory,
      };
      const totalEnabled = tasks.filter((t) => t.enabled).length;
      const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
        reverted, plantName, localeRef.current, totalEnabled
      );
      await persist(
        tasks.map((t) =>
          t.id === taskId ? { ...reverted, notificationIds: ids, lastVariantIndex } : t
        )
      );
    },
    [tasks, persist]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      const task = tasks.find((t) => t.id === taskId);
      if (task) await cancelAllTaskNotifications(task);
      await persist(tasks.filter((t) => t.id !== taskId));
    },
    [tasks, persist]
  );

  const toggleEnabled = useCallback(
    async (taskId: string, plantName: string) => {
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;
      await cancelAllTaskNotifications(task);
      if (task.enabled) {
        await persist(
          tasks.map((t) =>
            t.id === taskId
              ? { ...t, enabled: false, notificationIds: [], notificationId: undefined, plantName }
              : t
          )
        );
      } else {
        const totalEnabled = tasks.filter((t) => t.enabled).length + 1;
        const { ids, lastVariantIndex } = await scheduleTaskOccurrences(
          { ...task, enabled: true, plantName }, plantName, localeRef.current, totalEnabled
        );
        await persist(
          tasks.map((t) =>
            t.id === taskId
              ? { ...t, enabled: true, notificationIds: ids, notificationId: undefined, plantName, lastVariantIndex }
              : t
          )
        );
      }
    },
    [tasks, persist]
  );

  return {
    tasks,
    loading,
    addTask,
    updateTask,
    markWatered,
    revertWatered,
    deleteTask,
    toggleEnabled,
    requestPermission,
  };
}
