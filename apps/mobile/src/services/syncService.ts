import { parseItemResponse } from "../api/validators";
import type { ItemResponse } from "../types/api";
import { validateApiBaseUrl } from "../utils/dateUtils";
import {
  dbApplySyncSnapshot,
  dbExportSyncSnapshot,
  type SyncCompletionSnapshot,
} from "./localDb";
import {
  type CloudAuthSession,
  getCloudAuthSession,
  saveCloudAuthSession,
  updateCloudLastSyncedAt,
} from "./secureStorage";

interface AuthEndpointResponse {
  access_token: string;
  user: {
    id: string;
    email: string;
  };
}

interface SyncEndpointResponse {
  server_time: string;
  items: unknown[];
  deleted_item_ids: unknown[];
  completions: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractErrorDetail(body: unknown, fallback: string): string {
  if (!isRecord(body)) {
    return fallback;
  }
  if (typeof body.detail === "string" && body.detail.trim()) {
    return body.detail.trim();
  }
  if (Array.isArray(body.detail) && body.detail.length > 0) {
    const first = body.detail[0];
    if (isRecord(first) && typeof first.msg === "string" && first.msg.trim()) {
      return first.msg.replace(/^Value error,\s*/i, "").trim();
    }
  }
  return fallback;
}

async function postAuth(
  serverUrl: string,
  path: "/api/v1/auth/register" | "/api/v1/auth/login",
  email: string,
  password: string,
): Promise<CloudAuthSession> {
  const urlCheck = validateApiBaseUrl(serverUrl);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error);
  }
  const normalizedUrl = urlCheck.normalized;

  let response: Response;
  try {
    response = await fetch(`${normalizedUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network error.";
    throw new Error(`Could not reach sync server (${normalizedUrl}): ${reason}`, {
      cause: err,
    });
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    throw new Error(extractErrorDetail(parsed, `Authentication failed (HTTP ${response.status}).`));
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.access_token !== "string" ||
    !isRecord(parsed.user) ||
    typeof parsed.user.id !== "string" ||
    typeof parsed.user.email !== "string"
  ) {
    throw new Error("Invalid auth response from server.");
  }

  const authBody = parsed as unknown as AuthEndpointResponse;
  const session: CloudAuthSession = {
    token: authBody.access_token,
    userId: authBody.user.id,
    email: authBody.user.email,
    serverUrl: normalizedUrl,
    lastSyncedAt: null,
  };
  await saveCloudAuthSession(session);
  return session;
}

export async function registerCloudAccount(
  serverUrl: string,
  email: string,
  password: string,
): Promise<{ session: CloudAuthSession; syncedItems: number }> {
  const session = await postAuth(serverUrl, "/api/v1/auth/register", email, password);
  const syncResult = await syncCloudNow();
  const updated = (await getCloudAuthSession()) ?? session;
  return { session: updated, syncedItems: syncResult.itemCount };
}

export async function loginCloudAccount(
  serverUrl: string,
  email: string,
  password: string,
): Promise<{ session: CloudAuthSession; syncedItems: number }> {
  const session = await postAuth(serverUrl, "/api/v1/auth/login", email, password);
  const syncResult = await syncCloudNow();
  const updated = (await getCloudAuthSession()) ?? session;
  return { session: updated, syncedItems: syncResult.itemCount };
}

export async function logoutCloudAccount(): Promise<void> {
  await saveCloudAuthSession(null);
}

let inFlightSync: Promise<{
  synced: boolean;
  syncedAt: string | null;
  itemCount: number;
}> | null = null;

async function runSyncCloudInternal(): Promise<{
  synced: boolean;
  syncedAt: string | null;
  itemCount: number;
}> {
  const session = await getCloudAuthSession();
  if (!session) {
    return { synced: false, syncedAt: null, itemCount: 0 };
  }

  const snapshot = await dbExportSyncSnapshot();
  let response: Response;
  try {
    response = await fetch(`${session.serverUrl}/api/v1/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify(snapshot),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network error.";
    throw new Error(`Could not reach sync server: ${reason}`, { cause: err });
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (response.status === 401) {
    await saveCloudAuthSession(null);
    throw new Error("Session expired. Please sign in again to resume cloud sync.");
  }

  if (!response.ok) {
    throw new Error(extractErrorDetail(parsed, `Sync failed (HTTP ${response.status}).`));
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.server_time !== "string" ||
    !Array.isArray(parsed.items) ||
    !Array.isArray(parsed.deleted_item_ids) ||
    !Array.isArray(parsed.completions)
  ) {
    throw new Error("Invalid sync response from server.");
  }

  const syncBody = parsed as unknown as SyncEndpointResponse;
  const remoteItems: ItemResponse[] = syncBody.items.map((raw) => parseItemResponse(raw));
  const deletedIds: string[] = syncBody.deleted_item_ids.filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  );
  const remoteCompletions: SyncCompletionSnapshot[] = [];
  for (const raw of syncBody.completions) {
    if (
      isRecord(raw) &&
      typeof raw.item_id === "string" &&
      typeof raw.completed_date === "string" &&
      typeof raw.completed_at === "string"
    ) {
      remoteCompletions.push({
        item_id: raw.item_id,
        completed_date: raw.completed_date,
        completed_at: raw.completed_at,
      });
    }
  }

  await dbApplySyncSnapshot(
    remoteItems,
    deletedIds,
    remoteCompletions,
    snapshot.deleted_item_ids,
  );
  await updateCloudLastSyncedAt(syncBody.server_time);
  return {
    synced: true,
    syncedAt: syncBody.server_time,
    itemCount: remoteItems.length,
  };
}

export async function syncCloudNow(): Promise<{
  synced: boolean;
  syncedAt: string | null;
  itemCount: number;
}> {
  if (inFlightSync) {
    return inFlightSync;
  }
  const job = runSyncCloudInternal().finally(() => {
    if (inFlightSync === job) {
      inFlightSync = null;
    }
  });
  inFlightSync = job;
  return job;
}

let pendingBackgroundSync = false;
let pendingBackgroundCallback: (() => void) | undefined;

export function triggerBackgroundCloudSync(onSynced?: () => void): void {
  if (inFlightSync) {
    pendingBackgroundSync = true;
    if (onSynced) {
      pendingBackgroundCallback = onSynced;
    }
    return;
  }
  void syncCloudNow()
    .then((res) => {
      if (res.synced && onSynced) {
        onSynced();
      }
    })
    .catch(() => undefined)
    .finally(() => {
      if (pendingBackgroundSync) {
        const nextCb = pendingBackgroundCallback;
        pendingBackgroundSync = false;
        pendingBackgroundCallback = undefined;
        triggerBackgroundCloudSync(nextCb);
      }
    });
}
