import type {
  ApiErrorResponse,
  HealthResponse,
  ItemListResponse,
  ItemResponse,
  ItemType,
  ProviderFailureDetail,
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
  if (value !== "event" && value !== "kill_switch") {
    throw new ContractValidationError(`Invalid item_type '${String(value)}'.`);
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
    image_url: expectString(raw, "image_url"),
    timezone: expectString(raw, "timezone"),
    provider_used: expectNullableString(raw, "provider_used"),
    is_all_day: expectBoolean(raw, "is_all_day"),
    event_start: expectNullableString(raw, "event_start"),
    event_end: expectNullableString(raw, "event_end"),
    venue: expectNullableString(raw, "venue"),
    notes: expectNullableString(raw, "notes"),
    charge_date: expectNullableString(raw, "charge_date"),
    cancel_url: expectNullableString(raw, "cancel_url"),
    is_canceled: expectBoolean(raw, "is_canceled"),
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
  return {
    detail: raw.detail,
    code: raw.code,
    provider_errors: providerErrors,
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
