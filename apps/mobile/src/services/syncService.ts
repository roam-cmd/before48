import { parseItemResponse } from "../api/validators";
import type { ItemResponse } from "../types/api";
import { validateApiBaseUrl } from "../utils/dateUtils";
import {
  dbApplySyncSnapshot,
  dbExportSyncSnapshot,
  type SyncCompletionSnapshot,
  type SyncTombstoneSnapshot,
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
  deleted_items?: unknown[];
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

export type CloudAuthResult =
  | { status: "authenticated"; session: CloudAuthSession; syncedItems: number }
  | { status: "verification_required"; email: string; message: string };

async function postJsonAuth(
  serverUrl: string,
  path:
    | "/api/v1/auth/register"
    | "/api/v1/auth/login"
    | "/api/v1/auth/verify-email"
    | "/api/v1/auth/resend-verification"
    | "/api/v1/auth/forgot-password"
    | "/api/v1/auth/reset-password",
  payload: Record<string, string>,
): Promise<{ status: number; ok: boolean; parsed: unknown; normalizedUrl: string }> {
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
      body: JSON.stringify(payload),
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

  return { status: response.status, ok: response.ok, parsed, normalizedUrl };
}

async function saveSessionFromTokenBody(
  parsed: unknown,
  normalizedUrl: string,
): Promise<{ session: CloudAuthSession; syncedItems: number }> {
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
  const syncResult = await syncCloudNow();
  const updated = (await getCloudAuthSession()) ?? session;
  return { session: updated, syncedItems: syncResult.itemCount };
}

export async function registerCloudAccount(
  serverUrl: string,
  email: string,
  password: string,
): Promise<CloudAuthResult> {
  const { status, ok, parsed, normalizedUrl } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/register",
    { email: email.trim(), password },
  );
  if (!ok) {
    throw new Error(extractErrorDetail(parsed, `Registration failed (HTTP ${status}).`));
  }
  if (isRecord(parsed) && parsed.verification_required === true) {
    return {
      status: "verification_required",
      email: typeof parsed.email === "string" ? parsed.email : email.trim().toLowerCase(),
      message:
        typeof parsed.message === "string"
          ? parsed.message
          : "Enter the 6-digit verification code sent to your email.",
    };
  }
  const authed = await saveSessionFromTokenBody(parsed, normalizedUrl);
  return { status: "authenticated", ...authed };
}

export async function loginCloudAccount(
  serverUrl: string,
  email: string,
  password: string,
): Promise<CloudAuthResult> {
  const { status, ok, parsed, normalizedUrl } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/login",
    { email: email.trim(), password },
  );
  if (!ok) {
    const detail = extractErrorDetail(parsed, `Authentication failed (HTTP ${status}).`);
    if (status === 403 && /^EMAIL_NOT_VERIFIED:/i.test(detail)) {
      return {
        status: "verification_required",
        email: email.trim().toLowerCase(),
        message: detail.replace(/^EMAIL_NOT_VERIFIED:\s*/i, ""),
      };
    }
    throw new Error(detail);
  }
  const authed = await saveSessionFromTokenBody(parsed, normalizedUrl);
  return { status: "authenticated", ...authed };
}

export async function verifyCloudEmailOtp(
  serverUrl: string,
  email: string,
  code: string,
): Promise<{ session: CloudAuthSession; syncedItems: number }> {
  const { status, ok, parsed, normalizedUrl } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/verify-email",
    { email: email.trim(), code: code.trim() },
  );
  if (!ok) {
    throw new Error(extractErrorDetail(parsed, `Verification failed (HTTP ${status}).`));
  }
  return saveSessionFromTokenBody(parsed, normalizedUrl);
}

export async function resendCloudVerificationOtp(
  serverUrl: string,
  email: string,
): Promise<{ email: string; message: string }> {
  const { status, ok, parsed } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/resend-verification",
    { email: email.trim() },
  );
  if (!ok) {
    throw new Error(extractErrorDetail(parsed, `Could not resend code (HTTP ${status}).`));
  }
  return {
    email: isRecord(parsed) && typeof parsed.email === "string" ? parsed.email : email.trim(),
    message:
      isRecord(parsed) && typeof parsed.message === "string"
        ? parsed.message
        : "Sent a fresh 6-digit verification code.",
  };
}

export async function requestPasswordResetOtp(
  serverUrl: string,
  email: string,
): Promise<{ email: string; message: string }> {
  const { status, ok, parsed } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/forgot-password",
    { email: email.trim() },
  );
  if (!ok) {
    throw new Error(extractErrorDetail(parsed, `Could not send reset code (HTTP ${status}).`));
  }
  return {
    email: isRecord(parsed) && typeof parsed.email === "string" ? parsed.email : email.trim(),
    message:
      isRecord(parsed) && typeof parsed.message === "string"
        ? parsed.message
        : "Sent a 6-digit password reset code.",
  };
}

export async function confirmPasswordReset(
  serverUrl: string,
  email: string,
  code: string,
  newPassword: string,
): Promise<{ session: CloudAuthSession; syncedItems: number }> {
  const { status, ok, parsed, normalizedUrl } = await postJsonAuth(
    serverUrl,
    "/api/v1/auth/reset-password",
    { email: email.trim(), code: code.trim(), new_password: newPassword },
  );
  if (!ok) {
    throw new Error(extractErrorDetail(parsed, `Password reset failed (HTTP ${status}).`));
  }
  return saveSessionFromTokenBody(parsed, normalizedUrl);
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

  const snapshot = await dbExportSyncSnapshot(session.lastSyncedAt);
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
  const remoteTombstones: SyncTombstoneSnapshot[] = [];
  if (Array.isArray(syncBody.deleted_items)) {
    for (const raw of syncBody.deleted_items) {
      if (isRecord(raw) && typeof raw.id === "string" && typeof raw.deleted_at === "string") {
        remoteTombstones.push({ id: raw.id, deleted_at: raw.deleted_at });
      }
    }
  }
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
    remoteTombstones,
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
