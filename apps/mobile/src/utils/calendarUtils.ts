import type { ItemResponse, RepeatFrequency } from "../types/api";

export const EVENT_DOT_COLOR = "#2563EB";
export const KILL_SWITCH_DOT_COLOR = "#E11D48";
export const OVERDUE_DOT_COLOR = "#D97706";
export const CANCELED_DOT_COLOR = "#94A3B8";

export const TASK_ACTIVE_COLOR = "#7C3AED";
export const TASK_INCOMPLETE_COLOR = "#0EA5E9";
export const TASK_DONE_COLOR = "#16A34A";

export interface TaskDaySummary {
  total: number;
  done: number;
  status: "overdue" | "done" | "incomplete" | "active";
  color: string;
  label: string;
}

const MAX_DOTS_PER_DAY = 5;

export interface CalendarDot {
  key: string;
  color: string;
}

export interface CalendarDayMarking {
  dots?: CalendarDot[];
  selected?: boolean;
  selectedColor?: string;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function advanceDateByRecurrence(
  base: Date,
  frequency: RepeatFrequency,
  interval: number,
  step: number,
): Date {
  const safeInterval = Math.max(1, interval);
  const delta = safeInterval * step;
  const next = new Date(base.getTime());

  if (frequency === "daily") {
    next.setDate(base.getDate() + delta);
  } else if (frequency === "weekly") {
    next.setDate(base.getDate() + delta * 7);
  } else if (frequency === "monthly") {
    const targetMonth = base.getMonth() + delta;
    next.setDate(1);
    next.setMonth(targetMonth);
    const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(base.getDate(), maxDay));
  } else if (frequency === "yearly") {
    next.setDate(1);
    next.setFullYear(base.getFullYear() + delta);
    const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(base.getDate(), maxDay));
  }
  return next;
}

export function formatRepeatLabel(frequency: RepeatFrequency, interval: number): string | null {
  if (frequency === "none") {
    return null;
  }
  const n = Math.max(1, interval);
  if (n === 1) {
    const singular: Record<Exclude<RepeatFrequency, "none">, string> = {
      daily: "Daily",
      weekly: "Weekly",
      monthly: "Monthly",
      yearly: "Yearly",
    };
    return singular[frequency];
  }
  const pluralUnit: Record<Exclude<RepeatFrequency, "none">, string> = {
    daily: "days",
    weekly: "weeks",
    monthly: "months",
    yearly: "years",
  };
  return `Every ${n} ${pluralUnit[frequency]}`;
}

export function getNextOccurrenceDate(
  baseDate: Date,
  frequency: RepeatFrequency,
  interval: number,
  repeatUntilIso: string | null,
  now: Date,
): Date | null {
  const until = repeatUntilIso ? new Date(repeatUntilIso) : null;
  if (frequency === "none") {
    return baseDate;
  }
  if (baseDate.getTime() > now.getTime()) {
    return baseDate;
  }

  for (let step = 1; step <= 2000; step += 1) {
    const candidate = advanceDateByRecurrence(baseDate, frequency, interval, step);
    if (until && candidate.getTime() > until.getTime()) {
      return null;
    }
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }
  return null;
}

function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function isItemOverdue(item: ItemResponse, now: Date = new Date()): boolean {
  if (item.item_type === "kill_switch") {
    if (item.is_canceled || item.is_completed || !item.charge_date) {
      return false;
    }
    const base = new Date(item.charge_date);
    if (Number.isNaN(base.getTime())) {
      return false;
    }
    const next = getNextOccurrenceDate(
      base,
      item.repeat_frequency,
      item.repeat_interval,
      item.repeat_until,
      now,
    );
    if (next === null) {
      return true;
    }
    const compareTarget = item.is_all_day ? endOfLocalDay(next) : next;
    return compareTarget.getTime() < now.getTime();
  }

  if (item.item_type === "task") {
    if (item.is_completed) {
      return false;
    }
    if (item.deadline_at) {
      const deadline = new Date(item.deadline_at);
      if (!Number.isNaN(deadline.getTime())) {
        return deadline.getTime() < now.getTime();
      }
    }
    const refIso = item.is_all_day
      ? item.event_start
      : (item.event_end ?? item.event_start);
    if (!refIso) {
      return false;
    }
    const base = new Date(refIso);
    if (Number.isNaN(base.getTime())) {
      return false;
    }
    const next = getNextOccurrenceDate(
      base,
      item.repeat_frequency,
      item.repeat_interval,
      item.repeat_until,
      now,
    );
    if (next === null) {
      return true;
    }
    const compareTarget = item.is_all_day ? endOfLocalDay(next) : next;
    return compareTarget.getTime() < now.getTime();
  }

  if (item.is_completed) {
    return false;
  }

  const refIso = item.is_all_day
    ? item.event_start
    : (item.event_end ?? item.event_start);
  if (!refIso) {
    return false;
  }
  const base = new Date(refIso);
  if (Number.isNaN(base.getTime())) {
    return false;
  }
  const next = getNextOccurrenceDate(
    base,
    item.repeat_frequency,
    item.repeat_interval,
    item.repeat_until,
    now,
  );
  if (next === null) {
    return true;
  }
  const compareTarget = item.is_all_day ? endOfLocalDay(next) : next;
  return compareTarget.getTime() < now.getTime();
}

export function getItemDotColor(item: ItemResponse, now: Date = new Date()): string {
  if (item.item_type === "kill_switch" && item.is_canceled) {
    return CANCELED_DOT_COLOR;
  }
  if (item.item_type === "event" && item.is_completed) {
    return TASK_DONE_COLOR;
  }
  if (isItemOverdue(item, now)) {
    return OVERDUE_DOT_COLOR;
  }
  return item.item_type === "event" ? EVENT_DOT_COLOR : KILL_SWITCH_DOT_COLOR;
}

export function expandItemDatesForMonth(
  item: ItemResponse,
  year: number,
  monthIndex: number, // 0-11
): string[] {
  const iso = item.item_type === "kill_switch" ? item.charge_date : item.event_start;
  if (!iso) {
    return [];
  }
  const base = new Date(iso);
  if (Number.isNaN(base.getTime())) {
    return [];
  }

  const monthStart = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const monthEnd = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);

  if (item.repeat_frequency === "none") {
    if (base.getTime() >= monthStart.getTime() && base.getTime() <= monthEnd.getTime()) {
      return [toLocalDateKey(base)];
    }
    return [];
  }

  const until = item.repeat_until ? new Date(item.repeat_until) : null;
  const keys: string[] = [];
  for (let step = 0; step <= 2000; step += 1) {
    const candidate =
      step === 0
        ? base
        : advanceDateByRecurrence(base, item.repeat_frequency, item.repeat_interval, step);
    if (until && candidate.getTime() > until.getTime()) {
      break;
    }
    if (candidate.getTime() > monthEnd.getTime()) {
      break;
    }
    if (candidate.getTime() >= monthStart.getTime()) {
      keys.push(toLocalDateKey(candidate));
    }
  }
  return keys;
}

export function buildMarkedDates(
  items: ItemResponse[],
  selectedDateKey: string,
  year: number,
  monthIndex: number,
  now: Date = new Date(),
): Record<string, CalendarDayMarking> {
  const marks: Record<string, CalendarDayMarking> = {};

  for (const item of items) {
    const dateKeys = expandItemDatesForMonth(item, year, monthIndex);
    const color = getItemDotColor(item, now);

    for (const dateKey of dateKeys) {
      const existing = marks[dateKey] ?? { dots: [] };
      const dots = existing.dots ?? [];
      if (dots.length < MAX_DOTS_PER_DAY) {
        dots.push({ key: `${item.id}-${dateKey}`, color });
      }
      marks[dateKey] = { ...existing, dots };
    }
  }

  marks[selectedDateKey] = {
    ...(marks[selectedDateKey] ?? {}),
    selected: true,
    selectedColor: "#412D15",
  };

  return marks;
}

export function filterItemsByDateKey(
  items: ItemResponse[],
  dateKey: string,
): ItemResponse[] {
  const parts = dateKey.split("-");
  if (parts.length !== 3) {
    return [];
  }
  const year = Number(parts[0]);
  const monthIndex = Number(parts[1]) - 1;
  if (Number.isNaN(year) || Number.isNaN(monthIndex)) {
    return [];
  }
  return items.filter((item) =>
    expandItemDatesForMonth(item, year, monthIndex).includes(dateKey),
  );
}

export function buildTaskDaySummaries(
  items: ItemResponse[],
  year: number,
  monthIndex: number,
  now: Date = new Date(),
): Record<string, TaskDaySummary> {
  const tasks = items.filter((item) => item.item_type === "task");
  const buckets: Record<string, ItemResponse[]> = {};

  for (const task of tasks) {
    const dateKeys = expandItemDatesForMonth(task, year, monthIndex);
    for (const dateKey of dateKeys) {
      const list = buckets[dateKey] ?? [];
      list.push(task);
      buckets[dateKey] = list;
    }
  }

  const summaries: Record<string, TaskDaySummary> = {};
  const todayKey = toLocalDateKey(now);

  for (const [dateKey, dayTasks] of Object.entries(buckets)) {
    const total = dayTasks.length;
    const done = dayTasks.filter((t) => t.is_completed).length;
    const hasOverdue = dayTasks.some(
      (t) => !t.is_completed && (dateKey < todayKey || isItemOverdue(t, now)),
    );

    let status: TaskDaySummary["status"];
    let color: string;
    if (done === total) {
      status = "done";
      color = TASK_DONE_COLOR;
    } else if (hasOverdue) {
      status = "overdue";
      color = OVERDUE_DOT_COLOR;
    } else if (done > 0) {
      status = "incomplete";
      color = TASK_INCOMPLETE_COLOR;
    } else {
      status = "active";
      color = TASK_ACTIVE_COLOR;
    }

    const label = done > 0 && done < total ? `${done}/${total}` : String(total);
    summaries[dateKey] = { total, done, status, color, label };
  }

  return summaries;
}
