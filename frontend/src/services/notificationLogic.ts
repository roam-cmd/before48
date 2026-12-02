import type { ItemResponse } from "../types/api";

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

export type KillSwitchScheduleResult =
  | { kind: "none" }
  | { kind: "past_due" }
  | { kind: "scheduled_48h"; triggerAt: Date }
  | { kind: "urgent"; triggerAt: Date };

export function computeKillSwitchSchedule(
  item: Pick<ItemResponse, "item_type" | "is_canceled" | "charge_date" | "is_all_day">,
  now: Date = new Date(),
): KillSwitchScheduleResult {
  if (item.item_type !== "kill_switch" || item.is_canceled || !item.charge_date) {
    return { kind: "none" };
  }

  const chargeDate = new Date(item.charge_date);
  if (Number.isNaN(chargeDate.getTime())) {
    return { kind: "none" };
  }

  const msRemaining = chargeDate.getTime() - now.getTime();
  if (msRemaining <= 0) {
    return { kind: "past_due" };
  }

  if (msRemaining > FORTY_EIGHT_HOURS_MS) {
    return {
      kind: "scheduled_48h",
      triggerAt: new Date(chargeDate.getTime() - FORTY_EIGHT_HOURS_MS),
    };
  }

  // Less than 48h remaining: schedule an urgent reminder 1 hour from now (or half the remaining window).
  const delayMs = Math.min(ONE_HOUR_MS, Math.max(ONE_MINUTE_MS, Math.floor(msRemaining / 2)));
  return {
    kind: "urgent",
    triggerAt: new Date(now.getTime() + delayMs),
  };
}
