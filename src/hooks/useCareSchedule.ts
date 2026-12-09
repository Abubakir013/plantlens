import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useState, useEffect, useCallback } from 'react';

export interface CareTask {
  id: string;
  plantId: string;
  intervalDays: number;
  reminderHour: number;
  reminderMinute: number;
  lastWatered: string | null;
  history: string[];
  enabled: boolean;
  notificationId?: string;
}

const STORAGE_KEY = 'plantlens_care_v1';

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

/** True if the task was watered on this calendar day (from history). */
export function wateredOnDate(task: CareTask, date: Date): boolean {
  const key = dayKey(date);
  return task.history.some((entry) => dayKey(new Date(entry)) === key);
}

/**
 * True if watering is scheduled on this calendar day: the next due date
 * and every `intervalDays` after it (recurring). Paused tasks are never due.
 */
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

async function cancelNotification(notificationId: string | undefined) {
  if (!notificationId) return;
  await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
}

async function scheduleTaskNotification(
  task: CareTask,
  plantName: string
): Promise<string | undefined> {
  if (!task.enabled) return undefined;
  const dueDate = nextDueDate(task);
  const triggerDate = new Date(dueDate);
  triggerDate.setHours(task.reminderHour, task.reminderMinute, 0, 0);
  if (triggerDate <= new Date()) {
    triggerDate.setDate(triggerDate.getDate() + task.intervalDays);
  }
  const triggerInput: Notifications.NotificationTriggerInput = {
    type: Notifications.SchedulableTriggerInputTypes.DATE,
    date: triggerDate,
  };
  if (__DEV__) {
    const { status } = await Notifications.getPermissionsAsync();
    console.log('[Care] scheduleNotification', {
      plantName,
      triggerDate: triggerDate.toISOString(),
      permissionStatus: status,
      trigger: triggerInput,
    });
  }
  try {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `💧 Time to water ${plantName}`,
        body: 'Tap to mark it as done.',
        data: { screen: 'care', taskId: task.id },
      },
      trigger: triggerInput,
    });
    if (__DEV__) {
      const all = await Notifications.getAllScheduledNotificationsAsync();
      console.log('[Care] scheduled id:', id, '— total scheduled:', all.length);
    }
    return id;
  } catch (e) {
    console.warn('[Care] scheduleNotificationAsync failed:', e);
    return undefined;
  }
}

export function hasReminderForPlant(tasks: CareTask[], plantId: string): boolean {
  return tasks.some((t) => t.plantId === plantId);
}

/** Cancel and remove all care tasks for a given plant. Works directly on
 *  AsyncStorage so it can be called from outside the hook (e.g. deletePlant). */
export async function deleteTasksForPlant(plantId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const all: CareTask[] = JSON.parse(raw);
    const toDelete = all.filter((t) => t.plantId === plantId);
    for (const t of toDelete) await cancelNotification(t.notificationId);
    const remaining = all.filter((t) => t.plantId !== plantId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  } catch (e) {
    console.error('[Care] deleteTasksForPlant error:', e);
  }
}

export function useCareSchedule() {
  const [tasks, setTasks] = useState<CareTask[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then(async (raw) => {
        if (!raw) return;
        let parsed: CareTask[] = JSON.parse(raw);

        // Deduplicate: keep one reminder per plantId (merge history, cancel extras)
        const byPlant = new Map<string, CareTask[]>();
        for (const t of parsed) {
          const bucket = byPlant.get(t.plantId) ?? [];
          bucket.push(t);
          byPlant.set(t.plantId, bucket);
        }

        let didMigrate = false;
        const migrated: CareTask[] = [];

        for (const [, group] of byPlant) {
          if (group.length <= 1) {
            migrated.push(...group);
            continue;
          }
          didMigrate = true;
          // Winner = most recently watered (or first if all null)
          const winner = group.slice().sort((a, b) => {
            if (!a.lastWatered && !b.lastWatered) return 0;
            if (!a.lastWatered) return 1;
            if (!b.lastWatered) return -1;
            return new Date(b.lastWatered).getTime() - new Date(a.lastWatered).getTime();
          })[0];
          // Cancel losers' notifications
          for (const loser of group) {
            if (loser.id !== winner.id) {
              await cancelNotification(loser.notificationId);
            }
          }
          // Merge and dedupe history by YYYY-MM-DD prefix
          const allHistory = group.flatMap((t) => t.history);
          const seenDates = new Set<string>();
          const mergedHistory = allHistory
            .sort()
            .filter((entry) => {
              const prefix = entry.slice(0, 10);
              if (seenDates.has(prefix)) return false;
              seenDates.add(prefix);
              return true;
            });
          migrated.push({ ...winner, history: mergedHistory });
        }

        if (didMigrate) {
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(migrated)).catch(console.error);
        }

        // Orphan cleanup: remove tasks whose plant no longer exists
        const plantRaw = await AsyncStorage.getItem('plantlens_collection_v1');
        const validIds = new Set<string>(
          plantRaw
            ? (JSON.parse(plantRaw) as Array<{ id: string }>).map((p) => p.id)
            : []
        );
        const orphans = migrated.filter((t) => !validIds.has(t.plantId));
        if (orphans.length > 0) {
          for (const o of orphans) await cancelNotification(o.notificationId);
          const cleaned = migrated.filter((t) => validIds.has(t.plantId));
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned)).catch(console.error);
          setTasks(cleaned);
          return;
        }

        setTasks(migrated);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const persist = useCallback(async (updated: CareTask[]) => {
    setTasks(updated);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(console.error);
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    const { status } = await Notifications.requestPermissionsAsync();
    return status === 'granted';
  }, []);

  const addTask = useCallback(
    async (
      task: Omit<CareTask, 'id' | 'history' | 'notificationId'>,
      plantName: string
    ): Promise<CareTask> => {
      const id = `care_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const newTask: CareTask = { ...task, id, history: [], notificationId: undefined };
      if (task.enabled) {
        newTask.notificationId = await scheduleTaskNotification(newTask, plantName);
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
      await cancelNotification(existing.notificationId);
      const merged = { ...existing, ...updates };
      const notificationId = await scheduleTaskNotification(merged, plantName);
      const updated = tasks.map((t) => (t.id === taskId ? { ...merged, notificationId } : t));
      await persist(updated);
    },
    [tasks, persist]
  );

  const markWatered = useCallback(
    async (taskId: string, plantName: string) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;
      await cancelNotification(existing.notificationId);
      const now = new Date().toISOString();
      const updatedTask = { ...existing, lastWatered: now, history: [...existing.history, now] };
      const notificationId = await scheduleTaskNotification(updatedTask, plantName);
      const updated = tasks.map((t) => (t.id === taskId ? { ...updatedTask, notificationId } : t));
      await persist(updated);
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
      await cancelNotification(existing.notificationId);
      const reverted = { ...existing, lastWatered: prevLastWatered, history: prevHistory };
      const notificationId = await scheduleTaskNotification(reverted, plantName);
      const updated = tasks.map((t) => (t.id === taskId ? { ...reverted, notificationId } : t));
      await persist(updated);
    },
    [tasks, persist]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      const task = tasks.find((t) => t.id === taskId);
      await cancelNotification(task?.notificationId);
      await persist(tasks.filter((t) => t.id !== taskId));
    },
    [tasks, persist]
  );

  const toggleEnabled = useCallback(
    async (taskId: string, plantName: string) => {
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;
      if (task.enabled) {
        await cancelNotification(task.notificationId);
        const updated = tasks.map((t) =>
          t.id === taskId ? { ...t, enabled: false, notificationId: undefined } : t
        );
        await persist(updated);
      } else {
        const notificationId = await scheduleTaskNotification({ ...task, enabled: true }, plantName);
        const updated = tasks.map((t) =>
          t.id === taskId ? { ...t, enabled: true, notificationId } : t
        );
        await persist(updated);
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
