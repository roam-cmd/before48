import { describe, expect, it } from "vitest";

import { computeKillSwitchSchedule } from "../services/notificationLogic";

describe("computeKillSwitchSchedule", () => {
  const now = new Date("2026-12-02T12:00:00Z");

  it("schedules 48h prior when more than 48h remains", () => {
    const result = computeKillSwitchSchedule(
      {
        item_type: "kill_switch",
        is_canceled: false,
        charge_date: "2026-12-06T12:00:00Z",
        is_all_day: true,
      },
      now,
    );
    expect(result.kind).toBe("scheduled_48h");
    if (result.kind === "scheduled_48h") {
      expect(result.triggerAt.toISOString()).toBe("2026-12-04T12:00:00.000Z");
    }
  });

  it("returns urgent reminder when < 48h remains", () => {
    const result = computeKillSwitchSchedule(
      {
        item_type: "kill_switch",
        is_canceled: false,
        charge_date: "2026-12-03T12:00:00Z", // 24h left
        is_all_day: false,
      },
      now,
    );
    expect(result.kind).toBe("urgent");
    if (result.kind === "urgent") {
      expect(result.triggerAt.toISOString()).toBe("2026-12-02T13:00:00.000Z");
    }
  });

  it("returns past_due when charge_date is in the past", () => {
    const result = computeKillSwitchSchedule(
      {
        item_type: "kill_switch",
        is_canceled: false,
        charge_date: "2026-12-01T12:00:00Z",
        is_all_day: true,
      },
      now,
    );
    expect(result.kind).toBe("past_due");
  });

  it("returns none for canceled items or events", () => {
    expect(
      computeKillSwitchSchedule(
        {
          item_type: "kill_switch",
          is_canceled: true,
          charge_date: "2026-12-06T12:00:00Z",
          is_all_day: true,
        },
        now,
      ).kind,
    ).toBe("none");

    expect(
      computeKillSwitchSchedule(
        {
          item_type: "event",
          is_canceled: false,
          charge_date: null,
          is_all_day: false,
        },
        now,
      ).kind,
    ).toBe("none");
  });
});
