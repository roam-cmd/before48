import * as Updates from "expo-updates";

export interface UpdateInfo {
  releaseLabel: string | null;
  publishedAt: string | null;
  releaseNotes: string[];
}

export interface UpdateCheckResult {
  supported: boolean;
  isAvailable: boolean;
  info?: UpdateInfo;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractUpdateInfo(manifest: unknown): UpdateInfo {
  if (!isRecord(manifest)) {
    return { releaseLabel: null, publishedAt: null, releaseNotes: [] };
  }

  const publishedAt =
    typeof manifest.createdAt === "string" && manifest.createdAt.trim()
      ? manifest.createdAt.trim()
      : null;

  let releaseLabel: string | null = null;
  let releaseNotes: string[] = [];

  const manifestExtra = isRecord(manifest.extra) ? manifest.extra : null;
  const expoClient =
    manifestExtra && isRecord(manifestExtra.expoClient)
      ? manifestExtra.expoClient
      : null;

  if (expoClient) {
    const clientExtra = isRecord(expoClient.extra) ? expoClient.extra : null;
    if (clientExtra) {
      if (
        typeof clientExtra.releaseLabel === "string" &&
        clientExtra.releaseLabel.trim()
      ) {
        releaseLabel = clientExtra.releaseLabel.trim();
      }
      if (Array.isArray(clientExtra.releaseNotes)) {
        releaseNotes = clientExtra.releaseNotes
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0);
      } else if (
        typeof clientExtra.releaseNotes === "string" &&
        clientExtra.releaseNotes.trim()
      ) {
        releaseNotes = [clientExtra.releaseNotes.trim()];
      }
    }
    if (!releaseLabel && typeof expoClient.version === "string" && expoClient.version.trim()) {
      releaseLabel = `v${expoClient.version.trim()}`;
    }
  }

  return { releaseLabel, publishedAt, releaseNotes };
}

export async function checkForOtaUpdate(): Promise<UpdateCheckResult> {
  if (__DEV__ || !Updates.isEnabled) {
    return { supported: false, isAvailable: false };
  }
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      return { supported: true, isAvailable: false };
    }
    const info = extractUpdateInfo(result.manifest);
    return { supported: true, isAvailable: true, info };
  } catch (err) {
    return {
      supported: true,
      isAvailable: false,
      error: err instanceof Error ? err.message : "Could not check for updates.",
    };
  }
}

export async function downloadAndApplyOtaUpdate(): Promise<void> {
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}
