import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

const DEVICE_ID_KEY = "dropdate_device_id";
const GEMINI_KEY = "dropdate_gemini_key";
const OPENAI_KEY = "dropdate_openai_key";
const OPENROUTER_KEY = "dropdate_openrouter_key";
const API_BASE_URL_OVERRIDE_KEY = "dropdate_api_base_url_override";
const NOTIFICATION_MAP_KEY = "dropdate_notification_ids";
const TUTORIAL_COMPLETED_KEY = "dropdate_tutorial_completed";
const ACK_MISSED_TASKS_KEY = "dropdate_ack_missed_tasks";

const DEFAULT_API_BASE_URL = "http://10.0.2.2:8000";

export interface StoredVisionKeys {
  geminiKey: string | null;
  openaiKey: string | null;
  openrouterKey: string | null;
}

function normalizeOptionalSecret(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

let cachedDeviceId: string | null = null;
let cachedVisionKeys: StoredVisionKeys | null = null;
let cachedTutorialCompleted: boolean | null = null;

export async function warmupSecureStorage(): Promise<void> {
  await Promise.all([
    getOrCreateDeviceId(),
    getVisionKeys(),
    getTutorialCompleted(),
  ]);
}

export async function getOrCreateDeviceId(): Promise<string> {
  if (cachedDeviceId) {
    return cachedDeviceId;
  }
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing && existing.trim().length >= 8) {
    cachedDeviceId = existing.trim();
    return cachedDeviceId;
  }
  const generated = Crypto.randomUUID();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, generated);
  cachedDeviceId = generated;
  return generated;
}

export async function getVisionKeys(): Promise<StoredVisionKeys> {
  if (cachedVisionKeys) {
    return cachedVisionKeys;
  }
  const [geminiKey, openaiKey, openrouterKey] = await Promise.all([
    SecureStore.getItemAsync(GEMINI_KEY),
    SecureStore.getItemAsync(OPENAI_KEY),
    SecureStore.getItemAsync(OPENROUTER_KEY),
  ]);
  cachedVisionKeys = {
    geminiKey: normalizeOptionalSecret(geminiKey),
    openaiKey: normalizeOptionalSecret(openaiKey),
    openrouterKey: normalizeOptionalSecret(openrouterKey),
  };
  return cachedVisionKeys;
}

export async function saveVisionKeys(keys: StoredVisionKeys): Promise<void> {
  const normalized: StoredVisionKeys = {
    geminiKey: normalizeOptionalSecret(keys.geminiKey),
    openaiKey: normalizeOptionalSecret(keys.openaiKey),
    openrouterKey: normalizeOptionalSecret(keys.openrouterKey),
  };
  const pairs: [string, string | null][] = [
    [GEMINI_KEY, normalized.geminiKey],
    [OPENAI_KEY, normalized.openaiKey],
    [OPENROUTER_KEY, normalized.openrouterKey],
  ];

  await Promise.all(
    pairs.map(([storeKey, value]) =>
      value === null
        ? SecureStore.deleteItemAsync(storeKey)
        : SecureStore.setItemAsync(storeKey, value),
    ),
  );
  cachedVisionKeys = normalized;
}

export async function hasAnyVisionKey(): Promise<boolean> {
  const keys = await getVisionKeys();
  return Boolean(keys.geminiKey || keys.openaiKey || keys.openrouterKey);
}

export function getEnvApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, "");
  return envUrl && envUrl.length > 0 ? envUrl : DEFAULT_API_BASE_URL;
}

export async function getApiBaseUrlOverride(): Promise<string | null> {
  const stored = await SecureStore.getItemAsync(API_BASE_URL_OVERRIDE_KEY);
  return normalizeOptionalSecret(stored);
}

export async function saveApiBaseUrlOverride(url: string | null): Promise<void> {
  const normalized = normalizeOptionalSecret(url)?.replace(/\/+$/, "") ?? null;
  if (normalized === null) {
    await SecureStore.deleteItemAsync(API_BASE_URL_OVERRIDE_KEY);
  } else {
    await SecureStore.setItemAsync(API_BASE_URL_OVERRIDE_KEY, normalized);
  }
}

export async function getApiBaseUrl(): Promise<string> {
  const override = await getApiBaseUrlOverride();
  return override ?? getEnvApiBaseUrl();
}

export async function getNotificationMap(): Promise<Record<string, string>> {
  const raw = await SecureStore.getItemAsync(NOTIFICATION_MAP_KEY);
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v.length > 0) {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function setScheduledNotificationId(
  itemId: string,
  notificationId: string | null,
): Promise<void> {
  const current = await getNotificationMap();
  if (notificationId === null) {
    delete current[itemId];
  } else {
    current[itemId] = notificationId;
  }
  await SecureStore.setItemAsync(NOTIFICATION_MAP_KEY, JSON.stringify(current));
}

export async function getTutorialCompleted(): Promise<boolean> {
  if (cachedTutorialCompleted !== null) {
    return cachedTutorialCompleted;
  }
  const val = await SecureStore.getItemAsync(TUTORIAL_COMPLETED_KEY);
  cachedTutorialCompleted = val === "true";
  return cachedTutorialCompleted;
}

export async function setTutorialCompleted(completed: boolean): Promise<void> {
  cachedTutorialCompleted = completed;
  if (completed) {
    await SecureStore.setItemAsync(TUTORIAL_COMPLETED_KEY, "true");
  } else {
    await SecureStore.deleteItemAsync(TUTORIAL_COMPLETED_KEY);
  }
}

export async function getAcknowledgedMissedTaskIds(todayYmd: string): Promise<string[]> {
  const raw = await SecureStore.getItemAsync(ACK_MISSED_TASKS_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "date" in parsed &&
      "ids" in parsed &&
      (parsed as { date: unknown }).date === todayYmd &&
      Array.isArray((parsed as { ids: unknown }).ids)
    ) {
      return (parsed as { ids: unknown[] }).ids.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      );
    }
  } catch {
    // Ignore malformed cache.
  }
  return [];
}

export async function saveAcknowledgedMissedTaskIds(
  todayYmd: string,
  ids: string[],
): Promise<void> {
  await SecureStore.setItemAsync(
    ACK_MISSED_TASKS_KEY,
    JSON.stringify({ date: todayYmd, ids }),
  );
}
