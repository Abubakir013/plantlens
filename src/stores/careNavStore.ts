let pendingSelectDate: string | null = null;

export const careNavStore = {
  set(isoDate: string) { pendingSelectDate = isoDate; },
  consume(): string | null { const d = pendingSelectDate; pendingSelectDate = null; return d; },
};
