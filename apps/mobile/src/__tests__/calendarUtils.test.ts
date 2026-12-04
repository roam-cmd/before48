import { describe, expect, it } from "vitest";

import type { ItemResponse } from "../types/api";
import {
  buildMarkedDates,
  buildTaskDaySummaries,
  CANCELED_DOT_COLOR,
  EVENT_DOT_COLOR,
  filterItemsByDateKey,
  KILL_SWITCH_DOT_COLOR,
  OVERDUE_DOT_COLOR,
  TASK_ACTIVE_COLOR,
  TASK_DONE_COLOR,
  TASK_INCOMPLETE_COLOR,
} from "../utils/calendarUtils";

const BASE_ITEM: ItemResponse = {
  id: "1",
  item_type: "event",
  title: "Concert",
  timezone: "UTC",
  provider_used: "gemini",
  is_all_day: false,
  event_start: "2026-12-15T12:00:00Z",
  event_end: null,
  venue: null,
  notes: null,
  charge_date: null,
  cancel_url: null,
  alert_lead_hours: 48,
  is_canceled: false,
  is_completed: false,
  linked_event_id: null,
  linked_task_id: null,
  deadline_at: null,
  time_limit_minutes: null,
  repeat_frequency: "none",
  repeat_interval: 1,
  repeat_until: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

describe("calendarUtils", () => {
  const now = new Date("2026-12-10T00:00:00Z");

  it("marks overlapping items with multiple dots and distinguishes overdue vs canceled", () => {
    const items: ItemResponse[] = [
      BASE_ITEM,
      {
        ...BASE_ITEM,
        id: "1b",
        title: "Second Event Same Day",
      },
      {
        ...BASE_ITEM,
        id: "2",
        item_type: "kill_switch",
        title: "Netflix",
        event_start: null,
        charge_date: "2026-12-15T12:00:00Z",
        is_canceled: false,
      },
      {
        ...BASE_ITEM,
        id: "3",
        item_type: "kill_switch",
        title: "Overdue Invoice",
        event_start: null,
        charge_date: "2026-12-05T12:00:00Z",
        is_canceled: false,
      },
      {
        ...BASE_ITEM,
        id: "4",
        item_type: "kill_switch",
        title: "Spotify",
        event_start: null,
        charge_date: "2026-12-20T12:00:00Z",
        is_canceled: true,
      },
    ];

    const marks = buildMarkedDates(items, "2026-12-15", 2026, 11, now);
    expect(marks["2026-12-15"]?.selected).toBe(true);
    // Two overlapping events + one kill switch = 3 distinct dots on the same day
    expect(marks["2026-12-15"]?.dots).toHaveLength(3);
    expect(marks["2026-12-15"]?.dots?.map((d) => d.color)).toEqual([
      EVENT_DOT_COLOR,
      EVENT_DOT_COLOR,
      KILL_SWITCH_DOT_COLOR,
    ]);
    expect(marks["2026-12-05"]?.dots?.map((d) => d.color)).toEqual([OVERDUE_DOT_COLOR]);
    expect(marks["2026-12-20"]?.dots?.map((d) => d.color)).toEqual([CANCELED_DOT_COLOR]);

    expect(filterItemsByDateKey(items, "2026-12-15")).toHaveLength(3);
  });

  it("projects recurring items across the visible month", () => {
    const recurring: ItemResponse = {
      ...BASE_ITEM,
      id: "rec-1",
      title: "Biweekly Sync",
      event_start: "2026-12-02T12:00:00Z",
      repeat_frequency: "weekly",
      repeat_interval: 2,
    };

    const marks = buildMarkedDates([recurring], "2026-12-02", 2026, 11, now);
    expect(marks["2026-12-02"]?.dots).toHaveLength(1);
    expect(marks["2026-12-16"]?.dots).toHaveLength(1);
    expect(marks["2026-12-30"]?.dots).toHaveLength(1);
    expect(filterItemsByDateKey([recurring], "2026-12-16")).toHaveLength(1);
  });

  it("summarizes task calendar days with done, incomplete, active, and overdue colors", () => {
    const tasks: ItemResponse[] = [
      // Dec 15: 1 done, 1 not done -> incomplete (sky)
      {
        ...BASE_ITEM,
        id: "t1",
        item_type: "task",
        event_start: "2026-12-15T09:00:00Z",
        is_completed: true,
      },
      {
        ...BASE_ITEM,
        id: "t2",
        item_type: "task",
        event_start: "2026-12-15T12:00:00Z",
        is_completed: false,
      },
      // Dec 16: all done -> done (green)
      {
        ...BASE_ITEM,
        id: "t3",
        item_type: "task",
        event_start: "2026-12-16T09:00:00Z",
        is_completed: true,
      },
      // Dec 17: 0 done -> active (purple)
      {
        ...BASE_ITEM,
        id: "t4",
        item_type: "task",
        event_start: "2026-12-17T09:00:00Z",
        is_completed: false,
      },
      // Dec 05: past due -> overdue (amber)
      {
        ...BASE_ITEM,
        id: "t5",
        item_type: "task",
        event_start: "2026-12-05T09:00:00Z",
        is_completed: false,
      },
    ];

    const summaries = buildTaskDaySummaries(tasks, 2026, 11, now);
    expect(summaries["2026-12-15"]).toMatchObject({
      status: "incomplete",
      color: TASK_INCOMPLETE_COLOR,
      label: "1/2",
    });
    expect(summaries["2026-12-16"]).toMatchObject({
      status: "done",
      color: TASK_DONE_COLOR,
      label: "1",
    });
    expect(summaries["2026-12-17"]).toMatchObject({
      status: "active",
      color: TASK_ACTIVE_COLOR,
      label: "1",
    });
    expect(summaries["2026-12-05"]).toMatchObject({
      status: "overdue",
      color: OVERDUE_DOT_COLOR,
      label: "1",
    });
  });
});
