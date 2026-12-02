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

export function overdueDays(task: CareTask): number {
  const due = nextDueDate(task);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function isWateredToday(task: CareTask): boolean {
  if (!task.lastWatered) return false;
  const lw = new Date(task.lastWatered);
  const today = new Date();
  return (
    lw.getFullYear() === today.getFullYear() &&
    lw.getMonth() === today.getMonth() &&
    lw.getDate() === today.getDate()
  );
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
  const trigger = new Date(dueDate);
  trigger.setHours(task.reminderHour, task.reminderMinute, 0, 0);
  if (trigger <= new Date()) {
    trigger.setDate(trigger.getDate() + task.intervalDays);
  }
  const seconds = Math.max(60, Math.round((trigger.getTime() - Date.now()) / 1000));
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: `💧 Time to water ${plantName}`,
        body: 'Tap to mark it as done.',
        data: { screen: 'care', taskId: task.id },
      },
      trigger: { seconds } as Notifications.NotificationTriggerInput,
    });
  } catch {
    return undefined;
  }
}

export function useCareSchedule() {
  const [tasks, setTasks] = useState<CareTask[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setTasks(JSON.parse(raw));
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
