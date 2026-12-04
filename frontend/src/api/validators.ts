import type {
  AnalyticsResponse,
  ApiErrorResponse,
  ExtractedItemPreview,
  ExtractPreviewResponse,
  HealthResponse,
  HeatmapDay,
  ItemListResponse,
  ItemResponse,
  ItemType,
  ProviderFailureDetail,
  RepeatFrequency,
  WeeklyBar,
} from "../types/api";

export class ContractValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractValidationError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== "string") {
    throw new ContractValidationError(`Expected string for '${key}'.`);
  }
  return value;
}

function expectNullableString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new ContractValidationError(`Expected string or null for '${key}'.`);
  }
  return value;
}

function expectBoolean(obj: Record<string, unknown>, key: string): boolean {
  const value = obj[key];
  if (typeof value !== "boolean") {
    throw new ContractValidationError(`Expected boolean for '${key}'.`);
  }
  return value;
}

function expectNumber(obj: Record<string, unknown>, key: string): number {
  const value = obj[key];
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new ContractValidationError(`Expected number for '${key}'.`);
  }
  return value;
}

function expectItemType(obj: Record<string, unknown>, key: string): ItemType {
  const value = obj[key];
  if (value !== "event" && value !== "kill_switch" && value !== "task") {
    throw new ContractValidationError(`Invalid item_type '${String(value)}'.`);
  }
  return value;
}

function expectRepeatFrequency(obj: Record<string, unknown>, key: string): RepeatFrequency {
  const value = obj[key];
  if (
    value !== "none" &&
    value !== "daily" &&
    value !== "weekly" &&
    value !== "monthly" &&
    value !== "yearly"
  ) {
    throw new ContractValidationError(`Invalid repeat_frequency '${String(value)}'.`);
  }
  return value;
}

export function parseItemResponse(raw: unknown): ItemResponse {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected ItemResponse object.");
  }

  return {
    id: expectString(raw, "id"),
    item_type: expectItemType(raw, "item_type"),
    title: expectString(raw, "title"),
    timezone: expectString(raw, "timezone"),
    provider_used: expectNullableString(raw, "provider_used"),
    is_all_day: expectBoolean(raw, "is_all_day"),
    event_start: expectNullableString(raw, "event_start"),
    event_end: expectNullableString(raw, "event_end"),
    venue: expectNullableString(raw, "venue"),
    notes: expectNullableString(raw, "notes"),
    charge_date: expectNullableString(raw, "charge_date"),
    cancel_url: expectNullableString(raw, "cancel_url"),
    alert_lead_hours: typeof raw.alert_lead_hours === "number" ? raw.alert_lead_hours : 48,
    is_canceled: expectBoolean(raw, "is_canceled"),
    is_completed: expectBoolean(raw, "is_completed"),
    linked_event_id: expectNullableString(raw, "linked_event_id"),
    linked_task_id:
      "linked_task_id" in raw ? expectNullableString(raw, "linked_task_id") : null,
    deadline_at: "deadline_at" in raw ? expectNullableString(raw, "deadline_at") : null,
    time_limit_minutes:
      typeof raw.time_limit_minutes === "number" ? raw.time_limit_minutes : null,
    repeat_frequency: expectRepeatFrequency(raw, "repeat_frequency"),
    repeat_interval: expectNumber(raw, "repeat_interval"),
    repeat_until: expectNullableString(raw, "repeat_until"),
    created_at: expectString(raw, "created_at"),
    updated_at: expectString(raw, "updated_at"),
  };
}

export function parseItemListResponse(raw: unknown): ItemListResponse {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new ContractValidationError("Expected ItemListResponse object with items array.");
  }

  return {
    items: raw.items.map((entry) => parseItemResponse(entry)),
    total: expectNumber(raw, "total"),
  };
}

function parseProviderFailureDetail(raw: unknown): ProviderFailureDetail {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected ProviderFailureDetail object.");
  }
  const statusRaw = raw.status_code;
  const statusCode =
    statusRaw === null || statusRaw === undefined
      ? null
      : typeof statusRaw === "number"
        ? statusRaw
        : (() => {
            throw new ContractValidationError("Expected number or null for 'status_code'.");
          })();

  return {
    provider: expectString(raw, "provider"),
    status_code: statusCode,
    reason: expectString(raw, "reason"),
    retry_at: expectNullableString(raw, "retry_at"),
  };
}

export function parseApiErrorResponse(raw: unknown): ApiErrorResponse | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.detail !== "string" || typeof raw.code !== "string") {
    return null;
  }
  let providerErrors: ProviderFailureDetail[] | null = null;
  if (raw.provider_errors !== null && raw.provider_errors !== undefined) {
    if (!Array.isArray(raw.provider_errors)) {
      return null;
    }
    providerErrors = raw.provider_errors.map((entry) => parseProviderFailureDetail(entry));
  }
  const retryAt =
    raw.retry_at === null || raw.retry_at === undefined
      ? null
      : typeof raw.retry_at === "string"
        ? raw.retry_at
        : null;
  return {
    detail: raw.detail,
    code: raw.code,
    provider_errors: providerErrors,
    retry_at: retryAt,
  };
}

export function parseHealthResponse(raw: unknown): HealthResponse {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected HealthResponse object.");
  }
  return {
    status: expectString(raw, "status"),
    service: expectString(raw, "service"),
  };
}

function parseHeatmapDay(raw: unknown): HeatmapDay {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected HeatmapDay object.");
  }
  return {
    date: expectString(raw, "date"),
    count: expectNumber(raw, "count"),
    missed: typeof raw.missed === "number" ? raw.missed : 0,
    level: expectNumber(raw, "level"),
  };
}

function parseWeeklyBar(raw: unknown): WeeklyBar {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected WeeklyBar object.");
  }
  return {
    label: expectString(raw, "label"),
    date: expectString(raw, "date"),
    completed: expectNumber(raw, "completed"),
    missed: typeof raw.missed === "number" ? raw.missed : 0,
  };
}

export function parseAnalyticsResponse(raw: unknown): AnalyticsResponse {
  if (!isRecord(raw) || !Array.isArray(raw.heatmap) || !Array.isArray(raw.weekly_bars)) {
    throw new ContractValidationError("Expected AnalyticsResponse object.");
  }
  const reasons: Record<string, string> = {};
  if (isRecord(raw.missed_task_reasons)) {
    for (const [k, v] of Object.entries(raw.missed_task_reasons)) {
      if (typeof v === "string") {
        reasons[k] = v;
      }
    }
  }
  return {
    done_today: expectNumber(raw, "done_today"),
    total_tasks_completed: expectNumber(raw, "total_tasks_completed"),
    current_streak_days: expectNumber(raw, "current_streak_days"),
    upcoming_events_count: expectNumber(raw, "upcoming_events_count"),
    active_kill_switches_count: expectNumber(raw, "active_kill_switches_count"),
    missed_this_week: typeof raw.missed_this_week === "number" ? raw.missed_this_week : 0,
    weekly_completion_rate:
      typeof raw.weekly_completion_rate === "number" ? raw.weekly_completion_rate : 100,
    missed_task_reasons: reasons,
    heatmap: raw.heatmap.map((d) => parseHeatmapDay(d)),
    weekly_bars: raw.weekly_bars.map((b) => parseWeeklyBar(b)),
  };
}

function parseExtractedItemPreview(raw: unknown): ExtractedItemPreview {
  if (!isRecord(raw)) {
    throw new ContractValidationError("Expected ExtractedItemPreview object.");
  }
  return {
    item_type: expectItemType(raw, "item_type"),
    title: expectString(raw, "title"),
    is_all_day: expectBoolean(raw, "is_all_day"),
    event_start: expectNullableString(raw, "event_start"),
    event_end: expectNullableString(raw, "event_end"),
    venue: expectNullableString(raw, "venue"),
    notes: expectNullableString(raw, "notes"),
    charge_date: expectNullableString(raw, "charge_date"),
    cancel_url: expectNullableString(raw, "cancel_url"),
    repeat_frequency: expectRepeatFrequency(raw, "repeat_frequency"),
    repeat_interval: expectNumber(raw, "repeat_interval"),
    repeat_until: expectNullableString(raw, "repeat_until"),
  };
}

export function parseExtractPreviewResponse(raw: unknown): ExtractPreviewResponse {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new ContractValidationError("Expected ExtractPreviewResponse object.");
  }
  return {
    items: raw.items.map((entry) => parseExtractedItemPreview(entry)),
    provider_used: expectString(raw, "provider_used"),
    timezone: expectString(raw, "timezone"),
  };
}
