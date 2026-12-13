import { describe, expect, it } from "vitest";

import {
  computeDailyTasksSummarySchedule,
  computeEventReminderSchedule,
  computeKillSwitchSchedule,
  computeMissedRecapSchedule,
  formatLeadTimeLabel,
} from "../services/notificationLogic";

describe("computeKillSwitchSchedule", () => {
  const now = new Date("2026-12-02T12:00:00Z");

  it("schedules 48h prior by default when more than 48h remains", () => {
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
      expect(result.leadHours).toBe(48);
    }
  });

  it("supports custom lead times such as 1 week (168h)", () => {
    const result = computeKillSwitchSchedule(
      {
        item_type: "kill_switch",
        is_canceled: false,
        charge_date: "2026-12-20T12:00:00Z",
        is_all_day: true,
        alert_lead_hours: 168,
      },
      now,
    );
    expect(result.kind).toBe("scheduled_48h");
    if (result.kind === "scheduled_48h") {
      expect(result.triggerAt.toISOString()).toBe("2026-12-13T12:00:00.000Z");
      expect(result.leadHours).toBe(168);
    }
    expect(formatLeadTimeLabel(168)).toBe("1 week");
    expect(formatLeadTimeLabel(720)).toBe("1 month");
  });

  it("returns urgent reminder when less than lead time remains", () => {
    const result = computeKillSwitchSchedule(
      {
        item_type: "kill_switch",
        is_canceled: false,
        charge_date: "2026-12-03T12:00:00Z",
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

describe("computeEventReminderSchedule", () => {
  const now = new Date("2026-12-02T12:00:00Z");

  it("schedules 3 days (72h) before an upcoming event", () => {
    const result = computeEventReminderSchedule(
      {
        item_type: "event",
        event_start: "2026-12-10T12:00:00Z",
        is_all_day: false,
      },
      now,
    );
    expect(result.kind).toBe("scheduled_3d");
    if (result.kind === "scheduled_3d") {
      expect(result.triggerAt.toISOString()).toBe("2026-12-07T12:00:00.000Z");
    }
  });
});

describe("computeDailyTasksSummarySchedule", () => {
  it("schedules 6:00 PM today when incomplete daily tasks exist before 18:00", () => {
    const now = new Date(2026, 11, 3, 14, 0, 0, 0);
    const result = computeDailyTasksSummarySchedule(
      [
        { item_type: "task", repeat_frequency: "daily", is_completed: false },
        { item_type: "task", repeat_frequency: "daily", is_completed: true },
        { item_type: "task", repeat_frequency: "weekly", is_completed: false },
      ],
      now,
    );
    expect(result.kind).toBe("scheduled");
    expect(result.incompleteCount).toBe(1);
    expect(result.triggerAt?.getHours()).toBe(18);
    expect(result.triggerAt?.getDate()).toBe(3);
  });

  it("returns none when all daily tasks are completed", () => {
    const now = new Date(2026, 11, 3, 14, 0, 0, 0);
    const result = computeDailyTasksSummarySchedule(
      [{ item_type: "task", repeat_frequency: "daily", is_completed: true }],
      now,
    );
    expect(result.kind).toBe("none");
  });
});

describe("computeMissedRecapSchedule", () => {
  it("schedules 9:00 AM tomorrow for incomplete tasks and un-attended events due today", () => {
    const now = new Date(2026, 11, 12, 17, 0, 0, 0);
    const todayIso = new Date(2026, 11, 12, 10, 0, 0, 0).toISOString();
    const result = computeMissedRecapSchedule(
      [
        {
          id: "t1",
          title: "Push Git",
          item_type: "task",
          is_completed: false,
          event_start: todayIso,
          deadline_at: null,
          created_at: todayIso,
          repeat_frequency: "daily",
          repeat_interval: 1,
          repeat_until: null,
        },
        {
          id: "t2",
          title: "Weekly Review",
          item_type: "task",
          is_completed: false,
          event_start: todayIso,
          deadline_at: null,
          created_at: todayIso,
          repeat_frequency: "weekly",
          repeat_interval: 1,
          repeat_until: null,
        },
        {
          id: "e1",
          title: "Team Demo",
          item_type: "event",
          is_completed: false,
          event_start: todayIso,
          deadline_at: null,
          created_at: todayIso,
          repeat_frequency: "none",
          repeat_interval: 1,
          repeat_until: null,
        },
      ],
      now,
    );
    expect(result.kind).toBe("scheduled");
    expect(result.triggerAt?.getDate()).toBe(13);
    expect(result.triggerAt?.getHours()).toBe(9);
    // Daily task included; brand-new Weekly task excluded on Day 0
    expect(result.missedTasks.map((t) => t.id)).toEqual(["t1"]);
    expect(result.missedEvents.map((e) => e.id)).toEqual(["e1"]);
  });

  it("returns none when all today's tasks are done and events are attended", () => {
    const now = new Date(2026, 11, 12, 17, 0, 0, 0);
    const todayIso = new Date(2026, 11, 12, 10, 0, 0, 0).toISOString();
    const result = computeMissedRecapSchedule(
      [
        {
          id: "t1",
          title: "Push Git",
          item_type: "task",
          is_completed: true,
          event_start: todayIso,
          deadline_at: null,
          created_at: todayIso,
          repeat_frequency: "daily",
          repeat_interval: 1,
          repeat_until: null,
        },
        {
          id: "e1",
          title: "Team Demo",
          item_type: "event",
          is_completed: true,
          event_start: todayIso,
          deadline_at: null,
          created_at: todayIso,
          repeat_frequency: "none",
          repeat_interval: 1,
          repeat_until: null,
        },
      ],
      now,
    );
    expect(result.kind).toBe("none");
  });
});
