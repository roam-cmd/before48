import { describe, expect, it } from "vitest";

import {
  isValidHttpUrl,
  normalizeDateOnlyRenewal,
  validateApiBaseUrl,
} from "../utils/dateUtils";

describe("dateUtils & URL validation", () => {
  it("rejects localhost and 127.0.0.1 for Android API endpoints", () => {
    expect(validateApiBaseUrl("http://localhost:8000").ok).toBe(false);
    expect(validateApiBaseUrl("http://127.0.0.1:8000").ok).toBe(false);
  });

  it("accepts emulator loopback, LAN IPs, and HTTPS URLs", () => {
    const emu = validateApiBaseUrl("http://10.0.2.2:8000/");
    expect(emu).toEqual({ ok: true, normalized: "http://10.0.2.2:8000" });

    const lan = validateApiBaseUrl("http://192.168.1.50:8000");
    expect(lan).toEqual({ ok: true, normalized: "http://192.168.1.50:8000" });

    const prod = validateApiBaseUrl("https://api.dropdate.app");
    expect(prod).toEqual({ ok: true, normalized: "https://api.dropdate.app" });
  });

  it("normalizes date-only renewal to 09:00 local time", () => {
    const input = new Date(2026, 11, 10, 0, 0, 0, 0);
    const out = normalizeDateOnlyRenewal(input);
    expect(out.getHours()).toBe(9);
    expect(out.getMinutes()).toBe(0);
  });

  it("validates cancellation URLs", () => {
    expect(isValidHttpUrl("https://netflix.com/cancel")).toBe(true);
    expect(isValidHttpUrl("spotify.com/account")).toBe(true);
    expect(isValidHttpUrl("not a url")).toBe(false);
  });
});
