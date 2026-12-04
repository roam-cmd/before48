import { describe, expect, it } from "vitest";

import { generateLocalIcs } from "../services/localIcsService";
import type { ItemResponse } from "../types/api";

function sampleEvent(overrides: Partial<ItemResponse> = {}): ItemResponse {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    item_type: "event",
    title: "Team Standup, Weekly",
    timezone: "Asia/Singapore",
    provider_used: "gemini",
    is_all_day: false,
    event_start: "2026-12-10T09:00:00+08:00",
    event_end: "2026-12-10T10:00:00+08:00",
    venue: "Room 4A",
    notes: "Bring slides",
    charge_date: null,
    cancel_url: null,
    alert_lead_hours: 48,
    is_canceled: false,
    is_completed: false,
    linked_event_id: null,
    linked_task_id: null,
    deadline_at: null,
    time_limit_minutes: null,
    repeat_frequency: "weekly",
    repeat_interval: 1,
    repeat_until: null,
    created_at: "2026-12-03T00:00:00Z",
    updated_at: "2026-12-03T00:00:00Z",
    ...overrides,
  };
}

describe("generateLocalIcs", () => {
  it("generates valid RFC 5545 VCALENDAR with RRULE and escaped summary", () => {
    const { content, filename } = generateLocalIcs(sampleEvent());
    expect(filename).toBe("team-standup-weekly.ics");
    expect(content).toContain("BEGIN:VCALENDAR");
    expect(content).toContain("SUMMARY:Team Standup\\, Weekly");
    expect(content).toContain("LOCATION:Room 4A");
    expect(content).toContain("RRULE:FREQ=WEEKLY");
    expect(content).toContain("END:VCALENDAR");
  });

  it("uses VALUE=DATE with exclusive next-day DTEND for all-day events", () => {
    const { content } = generateLocalIcs(
      sampleEvent({ is_all_day: true, event_end: null, repeat_frequency: "none" }),
    );
    expect(content).toContain("DTSTART;VALUE=DATE:20261210");
    expect(content).toContain("DTEND;VALUE=DATE:20261211");
  });

  it("rejects non-event items", () => {
    expect(() =>
      generateLocalIcs(sampleEvent({ item_type: "kill_switch" })),
    ).toThrow(/Only Event items/);
  });
});
