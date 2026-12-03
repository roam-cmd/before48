import { describe, expect, it } from "vitest";

import {
  ContractValidationError,
  parseApiErrorResponse,
  parseItemListResponse,
  parseItemResponse,
} from "../api/validators";

const VALID_ITEM = {
  id: "11111111-2222-3333-4444-555555555555",
  item_type: "event",
  title: "Founders Meetup",
  timezone: "Asia/Singapore",
  provider_used: "gemini",
  is_all_day: false,
  event_start: "2026-12-18T19:00:00+08:00",
  event_end: "2026-12-18T21:00:00+08:00",
  venue: "Lau Pa Sat",
  notes: "Bring ID",
  charge_date: null,
  cancel_url: null,
  is_canceled: false,
  is_completed: false,
  linked_event_id: null,
  repeat_frequency: "none",
  repeat_interval: 1,
  repeat_until: null,
  created_at: "2026-12-02T10:00:00Z",
  updated_at: "2026-12-02T10:00:00Z",
};

describe("API contract validators", () => {
  it("parses valid ItemResponse and ItemListResponse", () => {
    const item = parseItemResponse(VALID_ITEM);
    expect(item.id).toBe(VALID_ITEM.id);
    expect(item.item_type).toBe("event");

    const list = parseItemListResponse({ items: [VALID_ITEM], total: 1 });
    expect(list.total).toBe(1);
    expect(list.items).toHaveLength(1);
  });

  it("throws ContractValidationError on malformed payload", () => {
    expect(() =>
      parseItemResponse({
        ...VALID_ITEM,
        item_type: "unknown_type",
      }),
    ).toThrow(ContractValidationError);

    expect(() =>
      parseItemResponse({
        ...VALID_ITEM,
        is_canceled: "false",
      }),
    ).toThrow(ContractValidationError);
  });

  it("parses ApiErrorResponse with provider_errors and retry_at", () => {
    const err = parseApiErrorResponse({
      detail: "All configured Vision providers failed.",
      code: "VISION_PROVIDERS_EXHAUSTED",
      retry_at: "2026-12-03T08:00:00Z",
      provider_errors: [
        {
          provider: "gemini",
          status_code: 429,
          reason: "Quota",
          retry_at: "2026-12-03T08:00:00Z",
        },
      ],
    });
    expect(err).not.toBeNull();
    expect(err?.code).toBe("VISION_PROVIDERS_EXHAUSTED");
    expect(err?.retry_at).toBe("2026-12-03T08:00:00Z");
    expect(err?.provider_errors?.[0].provider).toBe("gemini");
    expect(err?.provider_errors?.[0].retry_at).toBe("2026-12-03T08:00:00Z");
  });
});
