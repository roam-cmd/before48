import type { ItemResponse } from "../types/api";
import { getNextOccurrenceDate } from "../utils/calendarUtils";

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;
const THREE_DAYS_MS = 72 * ONE_HOUR_MS;

export const DEFAULT_KILL_SWITCH_LEAD_HOURS = 48;

export interface LeadTimePreset {
  hours: number;
  label: string;
}

export const KILL_SWITCH_LEAD_PRESETS: LeadTimePreset[] = [
  { hours: 24, label: "24h" },
  { hours: 48, label: "48h" },
  { hours: 72, label: "3 Days" },
  { hours: 168, label: "1 Week" },
  { hours: 336, label: "2 Weeks" },
  { hours: 720, label: "1 Month" },
];

export function formatLeadTimeLabel(hours: number): string {
  const safe = Math.max(1, Math.round(hours));
  if (safe === 720) {
    return "1 month";
  }
  if (safe % 168 === 0) {
    const weeks = safe / 168;
    return weeks === 1 ? "1 week" : `${weeks} weeks`;
  }
  if (safe >= 72 && safe % 24 === 0) {
    const days = safe / 24;
    return `${days} days`;
  }
  return `${safe}h`;
}

export type KillSwitchScheduleResult =
  | { kind: "none" }
  | { kind: "past_due" }
  | { kind: "scheduled_48h"; triggerAt: Date; leadHours: number }
  | { kind: "urgent"; triggerAt: Date; leadHours: number };

export function computeKillSwitchSchedule(
  item: Pick<
    ItemResponse,
    "item_type" | "is_canceled" | "charge_date" | "is_all_day"
  > &
    Partial<
      Pick<
        ItemResponse,
        | "is_completed"
        | "repeat_frequency"
        | "repeat_interval"
        | "repeat_until"
        | "alert_lead_hours"
      >
    >,
  now: Date = new Date(),
): KillSwitchScheduleResult {
  if (
    item.item_type !== "kill_switch" ||
    item.is_canceled ||
    item.is_completed ||
    !item.charge_date
  ) {
    return { kind: "none" };
  }

  const baseDate = new Date(item.charge_date);
  if (Number.isNaN(baseDate.getTime())) {
    return { kind: "none" };
  }

  const effectiveCharge = getNextOccurrenceDate(
    baseDate,
    item.repeat_frequency ?? "none",
    item.repeat_interval ?? 1,
    item.repeat_until ?? null,
    now,
  );
  if (!effectiveCharge) {
    return { kind: "past_due" };
  }

  const msRemaining = effectiveCharge.getTime() - now.getTime();
  if (msRemaining <= 0) {
    return { kind: "past_due" };
  }

  const leadHours = Math.max(1, item.alert_lead_hours ?? DEFAULT_KILL_SWITCH_LEAD_HOURS);
  const leadMs = leadHours * ONE_HOUR_MS;

  if (msRemaining > leadMs) {
    return {
      kind: "scheduled_48h",
      triggerAt: new Date(effectiveCharge.getTime() - leadMs),
      leadHours,
    };
  }

  const delayMs = Math.min(ONE_HOUR_MS, Math.max(ONE_MINUTE_MS, Math.floor(msRemaining / 2)));
  return {
    kind: "urgent",
    triggerAt: new Date(now.getTime() + delayMs),
    leadHours,
  };
}

export type EventReminderScheduleResult =
  | { kind: "none" }
  | { kind: "past_due" }
  | { kind: "scheduled_3d"; triggerAt: Date }
  | { kind: "soon"; triggerAt: Date };

export function computeEventReminderSchedule(
  item: Pick<ItemResponse, "item_type" | "event_start" | "is_all_day"> &
    Partial<
      Pick<ItemResponse, "is_completed" | "repeat_frequency" | "repeat_interval" | "repeat_until">
    >,
  now: Date = new Date(),
): EventReminderScheduleResult {
  if (item.item_type !== "event" || !item.event_start || item.is_completed) {
    return { kind: "none" };
  }

  const baseDate = new Date(item.event_start);
  if (Number.isNaN(baseDate.getTime())) {
    return { kind: "none" };
  }

  const effectiveStart = getNextOccurrenceDate(
    baseDate,
    item.repeat_frequency ?? "none",
    item.repeat_interval ?? 1,
    item.repeat_until ?? null,
    now,
  );
  if (!effectiveStart) {
    return { kind: "past_due" };
  }

  const msRemaining = effectiveStart.getTime() - now.getTime();
  if (msRemaining <= 0) {
    return { kind: "past_due" };
  }

  if (msRemaining > THREE_DAYS_MS) {
    return {
      kind: "scheduled_3d",
      triggerAt: new Date(effectiveStart.getTime() - THREE_DAYS_MS),
    };
  }

  // Event is within 3 days: remind 2 hours before start (or halfway if < 2h left).
  const twoHoursMs = 2 * ONE_HOUR_MS;
  const triggerAt =
    msRemaining > twoHoursMs
      ? new Date(effectiveStart.getTime() - twoHoursMs)
      : new Date(now.getTime() + Math.max(ONE_MINUTE_MS, Math.floor(msRemaining / 2)));
  return { kind: "soon", triggerAt };
}

export interface DailyTasksSummarySchedule {
  kind: "scheduled" | "none";
  triggerAt?: Date;
  incompleteCount: number;
}

/**
 * Schedules a single smart summary notification 6 hours before the midnight
 * daily task reset (i.e. 18:00 / 6:00 PM local time) whenever there are
 * incomplete daily tasks.
 */
export function computeDailyTasksSummarySchedule(
  items: Pick<ItemResponse, "item_type" | "repeat_frequency" | "is_completed">[],
  now: Date = new Date(),
): DailyTasksSummarySchedule {
  const incompleteDaily = items.filter(
    (item) =>
      item.item_type === "task" &&
      item.repeat_frequency === "daily" &&
      !item.is_completed,
  );

  if (incompleteDaily.length === 0) {
    return { kind: "none", incompleteCount: 0 };
  }

  // 6 hours before midnight reset = 18:00 (6:00 PM) local time
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    18,
    0,
    0,
    0,
  );
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return {
    kind: "scheduled",
    triggerAt: target,
    incompleteCount: incompleteDaily.length,
  };
}

export const MISSED_RECAP_HOUR = 9;

export interface MissedRecapEntry {
  id: string;
  title: string;
}

export interface MissedRecapSchedule {
  kind: "scheduled" | "none";
  triggerAt?: Date;
  missedTasks: MissedRecapEntry[];
  missedEvents: MissedRecapEntry[];
}

type RecapItem = Pick<
  ItemResponse,
  | "id"
  | "title"
  | "item_type"
  | "is_completed"
  | "event_start"
  | "deadline_at"
  | "created_at"
  | "repeat_frequency"
  | "repeat_interval"
  | "repeat_until"
>;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function localDayDiff(a: Date, b: Date): number {
  return Math.round((startOfLocalDay(a).getTime() - startOfLocalDay(b).getTime()) / 86400000);
}

function parseLocalDay(iso: string | null | undefined): Date | null {
  if (!iso) {
    return null;
  }
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : startOfLocalDay(parsed);
}

/**
 * True when `day` is a cycle boundary for a recurring item anchored on `anchor`.
 * `minCycles` = 0 counts the anchor day itself (daily tasks / recurring events);
 * `minCycles` = 1 requires a full cycle to have passed (weekly/monthly/yearly tasks).
 */
function isRecurringDueOn(
  anchor: Date,
  day: Date,
  frequency: ItemResponse["repeat_frequency"],
  interval: number,
  minCycles: number,
): boolean {
  const safeInterval = Math.max(1, interval || 1);
  if (frequency === "daily") {
    const diff = localDayDiff(day, anchor);
    return diff >= minCycles * safeInterval && diff % safeInterval === 0;
  }
  if (frequency === "weekly") {
    const diff = localDayDiff(day, anchor);
    const cycle = 7 * safeInterval;
    return diff >= minCycles * cycle && diff % cycle === 0;
  }
  if (frequency === "monthly") {
    const monthDiff =
      (day.getFullYear() - anchor.getFullYear()) * 12 + (day.getMonth() - anchor.getMonth());
    return (
      monthDiff >= minCycles * safeInterval &&
      monthDiff % safeInterval === 0 &&
      day.getDate() === anchor.getDate()
    );
  }
  if (frequency === "yearly") {
    const yearDiff = day.getFullYear() - anchor.getFullYear();
    return (
      yearDiff >= minCycles * safeInterval &&
      yearDiff % safeInterval === 0 &&
      day.getMonth() === anchor.getMonth() &&
      day.getDate() === anchor.getDate()
    );
  }
  return false;
}

/**
 * Builds a single "Missed Yesterday" recap that fires at 9:00 AM tomorrow, listing
 * every task due today and every event happening today that is still not marked
 * Done / Attended. Rescheduled whenever items change, so completing an item before
 * midnight removes it from tomorrow's recap.
 */
export function computeMissedRecapSchedule(
  items: RecapItem[],
  now: Date = new Date(),
): MissedRecapSchedule {
  const today = startOfLocalDay(now);
  const missedTasks: MissedRecapEntry[] = [];
  const missedEvents: MissedRecapEntry[] = [];

  for (const item of items) {
    if (item.is_completed) {
      continue;
    }
    const untilDay = parseLocalDay(item.repeat_until);
    if (item.repeat_frequency !== "none" && untilDay && untilDay.getTime() < today.getTime()) {
      continue;
    }
    const startDay = parseLocalDay(item.event_start);
    if (!startDay) {
      continue;
    }

    if (item.item_type === "event") {
      const happensToday =
        item.repeat_frequency === "none"
          ? startDay.getTime() === today.getTime()
          : isRecurringDueOn(startDay, today, item.repeat_frequency, item.repeat_interval, 0);
      if (happensToday) {
        missedEvents.push({ id: item.id, title: item.title });
      }
      continue;
    }

    if (item.item_type !== "task") {
      continue;
    }

    if (item.repeat_frequency === "none") {
      const dueDay = parseLocalDay(item.deadline_at) ?? startDay;
      if (dueDay.getTime() === today.getTime()) {
        missedTasks.push({ id: item.id, title: item.title });
      }
      continue;
    }

    // Recurring tasks track from max(start, created) so new habits never retro-miss.
    const createdDay = parseLocalDay(item.created_at) ?? startDay;
    const anchor = startDay.getTime() > createdDay.getTime() ? startDay : createdDay;
    const minCycles = item.repeat_frequency === "daily" ? 0 : 1;
    if (isRecurringDueOn(anchor, today, item.repeat_frequency, item.repeat_interval, minCycles)) {
      missedTasks.push({ id: item.id, title: item.title });
    }
  }

  if (missedTasks.length === 0 && missedEvents.length === 0) {
    return { kind: "none", missedTasks, missedEvents };
  }

  const triggerAt = new Date(today);
  triggerAt.setDate(today.getDate() + 1);
  triggerAt.setHours(MISSED_RECAP_HOUR, 0, 0, 0);
  return { kind: "scheduled", triggerAt, missedTasks, missedEvents };
}

export type TaskDeadlineScheduleResult =
  | { kind: "none" }
  | { kind: "past_due" }
  | { kind: "scheduled_24h"; triggerAt: Date }
  | { kind: "urgent"; triggerAt: Date };

export function computeTaskDeadlineSchedule(
  item: Pick<ItemResponse, "item_type" | "is_completed" | "deadline_at">,
  now: Date = new Date(),
): TaskDeadlineScheduleResult {
  if (item.item_type !== "task" || item.is_completed || !item.deadline_at) {
    return { kind: "none" };
  }
  const deadline = new Date(item.deadline_at);
  if (Number.isNaN(deadline.getTime())) {
    return { kind: "none" };
  }
  const msRemaining = deadline.getTime() - now.getTime();
  if (msRemaining <= 0) {
    return { kind: "past_due" };
  }
  const twentyFourHoursMs = 24 * ONE_HOUR_MS;
  if (msRemaining > twentyFourHoursMs) {
    return {
      kind: "scheduled_24h",
      triggerAt: new Date(deadline.getTime() - twentyFourHoursMs),
    };
  }
  const delayMs = Math.min(ONE_HOUR_MS, Math.max(ONE_MINUTE_MS, Math.floor(msRemaining / 2)));
  return { kind: "urgent", triggerAt: new Date(now.getTime() + delayMs) };
}
