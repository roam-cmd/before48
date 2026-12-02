import {
  getApiBaseUrl,
  getOrCreateDeviceId,
  getVisionKeys,
} from "../services/secureStorage";
import type {
  HealthResponse,
  ItemListResponse,
  ItemResponse,
  ItemType,
  ItemUpdateRequest,
  ProviderFailureDetail,
} from "../types/api";
import { formatLocalIsoWithOffset, getDeviceTimezone } from "../utils/dateUtils";
import {
  parseApiErrorResponse,
  parseHealthResponse,
  parseItemListResponse,
  parseItemResponse,
} from "./validators";

export class DropDateApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly providerErrors: ProviderFailureDetail[];

  constructor(
    status: number,
    code: string,
    detail: string,
    providerErrors: ProviderFailureDetail[] = [],
  ) {
    super(detail);
    this.name = "DropDateApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.providerErrors = providerErrors;
  }
}

export interface ScreenshotAssetInput {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}

async function parseErrorAndThrow(response: Response): Promise<never> {
  let rawBody: unknown;
  try {
    rawBody = await response.json();
  } catch {
    rawBody = null;
  }

  const parsed = parseApiErrorResponse(rawBody);
  if (parsed) {
    throw new DropDateApiError(
      response.status,
      parsed.code,
      parsed.detail,
      parsed.provider_errors ?? [],
    );
  }

  const fallbackDetail =
    typeof rawBody === "object" &&
    rawBody !== null &&
    "detail" in rawBody &&
    typeof (rawBody as { detail: unknown }).detail === "string"
      ? (rawBody as { detail: string }).detail
      : `Request failed with HTTP ${response.status}.`;

  throw new DropDateApiError(response.status, "HTTP_ERROR", fallbackDetail);
}

async function requestJson(
  path: string,
  init: RequestInit = {},
  baseUrlOverride?: string,
): Promise<unknown> {
  const [baseUrl, deviceId] = await Promise.all([
    baseUrlOverride ? Promise.resolve(baseUrlOverride) : getApiBaseUrl(),
    getOrCreateDeviceId(),
  ]);

  const headers = new Headers(init.headers);
  headers.set("X-Device-Id", deviceId);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network request failed.";
    throw new DropDateApiError(0, "NETWORK_ERROR", `Could not reach server (${baseUrl}): ${reason}`);
  }

  if (!response.ok) {
    await parseErrorAndThrow(response);
  }

  if (response.status === 204) {
    return null;
  }
  return response.json();
}

export async function checkHealth(baseUrlOverride?: string): Promise<HealthResponse> {
  const baseUrl = baseUrlOverride ?? (await getApiBaseUrl());
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1/health`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network request failed.";
    throw new DropDateApiError(0, "NETWORK_ERROR", `Could not reach ${baseUrl}: ${reason}`);
  }
  if (!response.ok) {
    await parseErrorAndThrow(response);
  }
  return parseHealthResponse(await response.json());
}

export async function extractScreenshot(asset: ScreenshotAssetInput): Promise<ItemResponse> {
  const [baseUrl, deviceId, visionKeys] = await Promise.all([
    getApiBaseUrl(),
    getOrCreateDeviceId(),
    getVisionKeys(),
  ]);

  const formData = new FormData();
  const fileName = asset.fileName && asset.fileName.trim() ? asset.fileName : "screenshot.jpg";
  const mimeType = asset.mimeType && asset.mimeType.trim() ? asset.mimeType : "image/jpeg";

  // React Native FormData expects a { uri, name, type } file descriptor.
  const filePart = {
    uri: asset.uri,
    name: fileName,
    type: mimeType,
  } as unknown as Blob;

  formData.append("file", filePart);
  formData.append("timezone", getDeviceTimezone());
  formData.append("local_datetime", formatLocalIsoWithOffset(new Date()));

  const headers = new Headers();
  headers.set("X-Device-Id", deviceId);
  if (visionKeys.geminiKey) {
    headers.set("X-Gemini-Key", visionKeys.geminiKey);
  }
  if (visionKeys.openaiKey) {
    headers.set("X-OpenAI-Key", visionKeys.openaiKey);
  }
  if (visionKeys.openrouterKey) {
    headers.set("X-OpenRouter-Key", visionKeys.openrouterKey);
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1/items/extract`, {
      method: "POST",
      headers,
      body: formData,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network request failed.";
    throw new DropDateApiError(0, "NETWORK_ERROR", `Could not reach server (${baseUrl}): ${reason}`);
  }

  if (!response.ok) {
    await parseErrorAndThrow(response);
  }

  return parseItemResponse(await response.json());
}

export async function listItems(params?: {
  itemType?: ItemType;
  includeCanceled?: boolean;
}): Promise<ItemListResponse> {
  const query = new URLSearchParams();
  if (params?.itemType) {
    query.set("item_type", params.itemType);
  }
  if (params?.includeCanceled !== undefined) {
    query.set("include_canceled", String(params.includeCanceled));
  }
  const qs = query.toString();
  const raw = await requestJson(`/api/v1/items${qs ? `?${qs}` : ""}`);
  return parseItemListResponse(raw);
}

export async function getItem(itemId: string): Promise<ItemResponse> {
  const raw = await requestJson(`/api/v1/items/${itemId}`);
  return parseItemResponse(raw);
}

export async function updateItem(
  itemId: string,
  payload: ItemUpdateRequest,
): Promise<ItemResponse> {
  const raw = await requestJson(`/api/v1/items/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseItemResponse(raw);
}

export async function deleteItem(itemId: string): Promise<void> {
  await requestJson(`/api/v1/items/${itemId}`, { method: "DELETE" });
}

export async function fetchItemIcs(
  itemId: string,
): Promise<{ content: string; filename: string }> {
  const [baseUrl, deviceId] = await Promise.all([getApiBaseUrl(), getOrCreateDeviceId()]);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1/items/${itemId}/ics`, {
      headers: { "X-Device-Id": deviceId },
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network request failed.";
    throw new DropDateApiError(0, "NETWORK_ERROR", `Could not reach server (${baseUrl}): ${reason}`);
  }

  if (!response.ok) {
    await parseErrorAndThrow(response);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match && match[1] ? match[1] : `event-${itemId.slice(0, 8)}.ics`;
  const content = await response.text();
  return { content, filename };
}

export async function buildProofImageSource(
  imageUrl: string,
): Promise<{ uri: string; headers: Record<string, string> }> {
  const [baseUrl, deviceId] = await Promise.all([getApiBaseUrl(), getOrCreateDeviceId()]);
  const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${baseUrl}${imageUrl}`;
  return {
    uri: fullUrl,
    headers: { "X-Device-Id": deviceId },
  };
}
