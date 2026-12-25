import { describe, expect, it } from "vitest";

import {
  isOneTimeDoneExpired,
  ONE_TIME_DONE_RETENTION_DAYS,
} from "../utils/taskRetention";

describe("isOneTimeDoneExpired", () => {
  it("uses a 30-day default retention window", () => {
    expect(ONE_TIME_DONE_RETENTION_DAYS).toBe(30);
  });

  it("keeps tasks completed less than 30 days ago", () => {
    expect(isOneTimeDoneExpired("2026-12-25", "2026-12-25")).toBe(false);
    expect(isOneTimeDoneExpired("2026-12-01", "2026-12-25")).toBe(false);
    expect(isOneTimeDoneExpired("2026-11-26", "2026-12-25")).toBe(false); // 29 days
  });

  it("expires tasks completed 30 or more days ago", () => {
    expect(isOneTimeDoneExpired("2026-11-25", "2026-12-25")).toBe(true); // exactly 30 days
    expect(isOneTimeDoneExpired("2026-10-01", "2026-12-25")).toBe(true);
  });

  it("returns false for invalid dates", () => {
    expect(isOneTimeDoneExpired("invalid", "2026-12-25")).toBe(false);
    expect(isOneTimeDoneExpired("2026-11-01", "bad")).toBe(false);
  });
});
