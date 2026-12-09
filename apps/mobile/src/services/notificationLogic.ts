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
        "repeat_frequency" | "repeat_interval" | "repeat_until" | "alert_lead_hours"
      >
    >,
  now: Date = new Date(),
): KillSwitchScheduleResult {
  if (item.item_type !== "kill_switch" || item.is_canceled || !item.charge_date) {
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
