import {
  dbCreateItem,
  dbCreateItemsBatch,
  dbDeleteItem,
  dbDeleteItemsBulk,
  dbGetAnalytics,
  dbGetItem,
  dbListDeletedItems,
  dbListItems,
  dbRestoreItem,
  dbRestoreItemsBulk,
  dbUpdateItem,
  type DeletedItemRecord,
} from "../services/localDb";
import { generateLocalIcs } from "../services/localIcsService";
import {
  extractScreenshotOnDevice,
  LocalVisionError,
} from "../services/localVisionService";
import { triggerBackgroundCloudSync } from "../services/syncService";
import type {
  AnalyticsResponse,
  CaptureMode,
  ExtractPreviewResponse,
  HealthResponse,
  ItemBatchCreateRequest,
  ItemCreateRequest,
  ItemListResponse,
  ItemResponse,
  ItemType,
  ItemUpdateRequest,
  ProviderFailureDetail,
} from "../types/api";

export class DropDateApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly detail: string;
  readonly providerErrors: ProviderFailureDetail[];
  readonly retryAt: string | null;

  constructor(
    statusCode: number,
    code: string,
    detail: string,
    providerErrors: ProviderFailureDetail[] = [],
    retryAt: string | null = null,
  ) {
    super(detail);
    this.name = "DropDateApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.detail = detail;
    this.providerErrors = providerErrors;
    this.retryAt = retryAt;
  }
}

export interface ScreenshotAssetInput {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}

export async function checkHealth(): Promise<HealthResponse> {
  return { status: "ok", service: "dropdate-standalone-sqlite" };
}

export async function extractScreenshotPreview(
  asset: ScreenshotAssetInput,
  captureMode: CaptureMode = "event_or_kill_switch",
): Promise<ExtractPreviewResponse> {
  const mimeType = asset.mimeType && asset.mimeType.trim() ? asset.mimeType : "image/jpeg";
  try {
    return await extractScreenshotOnDevice(asset.uri, mimeType, captureMode);
  } catch (err) {
    if (err instanceof LocalVisionError) {
      throw new DropDateApiError(
        err.statusCode,
        err.code,
        err.message,
        err.providerErrors,
        err.retryAt,
      );
    }
    throw new DropDateApiError(
      500,
      "EXTRACTION_FAILED",
      err instanceof Error ? err.message : "Could not extract items from screenshot.",
    );
  }
}

export async function extractScreenshot(
  asset: ScreenshotAssetInput,
  captureMode: CaptureMode = "event_or_kill_switch",
): Promise<ItemResponse> {
  const preview = await extractScreenshotPreview(asset, captureMode);
  const first = preview.items[0];
  const isKill = first.item_type === "kill_switch";
  const created = await dbCreateItem(
    {
      item_type: first.item_type,
      title: first.title,
      timezone: preview.timezone,
      is_all_day: first.is_all_day,
      event_start: isKill ? null : first.event_start,
      event_end: isKill ? null : first.event_end,
      venue: first.item_type === "event" ? first.venue : null,
      notes: first.notes,
      charge_date: isKill ? first.charge_date : null,
      cancel_url: isKill ? first.cancel_url : null,
      repeat_frequency: first.repeat_frequency,
      repeat_interval: first.repeat_interval,
      repeat_until: first.repeat_until,
    },
    preview.provider_used,
  );
  triggerBackgroundCloudSync();
  return created;
}

export async function createItemsBatch(
  payload: ItemBatchCreateRequest,
  providerUsed: string | null = null,
): Promise<ItemListResponse> {
  const result = await dbCreateItemsBatch(payload.items, providerUsed);
  triggerBackgroundCloudSync();
  return result;
}

export async function getAnalytics(): Promise<AnalyticsResponse> {
  return dbGetAnalytics();
}

export async function listItems(params?: {
  itemType?: ItemType;
  includeCanceled?: boolean;
}): Promise<ItemListResponse> {
  return dbListItems(params);
}

export async function getItem(itemId: string): Promise<ItemResponse> {
  return dbGetItem(itemId);
}

export async function createItem(
  payload: ItemCreateRequest,
  providerUsed: string | null = null,
): Promise<ItemResponse> {
  const created = await dbCreateItem(payload, providerUsed);
  triggerBackgroundCloudSync();
  return created;
}

export async function updateItem(
  itemId: string,
  payload: ItemUpdateRequest,
): Promise<ItemResponse> {
  const updated = await dbUpdateItem(itemId, payload);
  triggerBackgroundCloudSync();
  return updated;
}

export async function deleteItem(itemId: string): Promise<void> {
  await dbDeleteItem(itemId);
  triggerBackgroundCloudSync();
}

export async function bulkDeleteItems(
  itemIds: string[],
): Promise<{ deleted_count: number }> {
  const result = await dbDeleteItemsBulk(itemIds);
  triggerBackgroundCloudSync();
  return result;
}

export async function listDeletedItems(): Promise<DeletedItemRecord[]> {
  return dbListDeletedItems();
}

export async function restoreItem(itemId: string): Promise<ItemResponse> {
  const restored = await dbRestoreItem(itemId);
  triggerBackgroundCloudSync();
  return restored;
}

export async function restoreItemsBulk(
  itemIds: string[],
): Promise<{ restored_count: number }> {
  const result = await dbRestoreItemsBulk(itemIds);
  triggerBackgroundCloudSync();
  return result;
}

export async function fetchItemIcs(
  itemId: string,
): Promise<{ content: string; filename: string }> {
  const item = await dbGetItem(itemId);
  return generateLocalIcs(item);
}
