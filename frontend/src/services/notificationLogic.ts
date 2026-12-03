import type { ItemResponse } from "../types/api";
import { getNextOccurrenceDate } from "../utils/calendarUtils";

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

export type KillSwitchScheduleResult =
  | { kind: "none" }
  | { kind: "past_due" }
  | { kind: "scheduled_48h"; triggerAt: Date }
  | { kind: "urgent"; triggerAt: Date };

export function computeKillSwitchSchedule(
  item: Pick<
    ItemResponse,
    "item_type" | "is_canceled" | "charge_date" | "is_all_day"
  > &
    Partial<Pick<ItemResponse, "repeat_frequency" | "repeat_interval" | "repeat_until">>,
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

  if (msRemaining > FORTY_EIGHT_HOURS_MS) {
    return {
      kind: "scheduled_48h",
      triggerAt: new Date(effectiveCharge.getTime() - FORTY_EIGHT_HOURS_MS),
    };
  }

  const delayMs = Math.min(ONE_HOUR_MS, Math.max(ONE_MINUTE_MS, Math.floor(msRemaining / 2)));
  return {
    kind: "urgent",
    triggerAt: new Date(now.getTime() + delayMs),
  };
}
