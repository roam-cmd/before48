import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { parseItemResponse } from "../api/validators";
import type { ItemResponse } from "../types/api";
import { toLocalDateKey } from "../utils/calendarUtils";
import {
  dbApplySyncSnapshot,
  dbExportSyncSnapshot,
  type OfflineBackupPayload,
  type SyncCompletionSnapshot,
  type SyncTombstoneSnapshot,
} from "./localDb";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function exportOfflineBackup(): Promise<{
  itemCount: number;
  completionCount: number;
  filename: string;
}> {
  const snapshot = await dbExportSyncSnapshot(null);
  const payload: OfflineBackupPayload = {
    app: "before48",
    version: 1,
    exported_at: new Date().toISOString(),
    items: snapshot.items,
    deleted_items: snapshot.deleted_items,
    completions: snapshot.completions,
  };
  const filename = `before48-backup-${toLocalDateKey(new Date())}.json`;
  const target = new File(Paths.cache, filename);
  target.write(JSON.stringify(payload, null, 2));

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Sharing is not available on this device.");
  }
  await Sharing.shareAsync(target.uri, {
    mimeType: "application/json",
    dialogTitle: "Export Before48 Backup",
  });
  return {
    itemCount: payload.items.length,
    completionCount: payload.completions.length,
    filename,
  };
}

export async function importOfflineBackup(rawJson: string): Promise<{
  itemCount: number;
  completionCount: number;
}> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson.trim());
  } catch {
    throw new Error("Invalid JSON. Paste the full contents of a Before48 backup file.");
  }
  if (!isRecord(decoded) || !Array.isArray(decoded.items)) {
    throw new Error("Invalid backup format: missing items array.");
  }

  const items: ItemResponse[] = decoded.items.map((raw) => parseItemResponse(raw));
  const tombstones: SyncTombstoneSnapshot[] = [];
  if (Array.isArray(decoded.deleted_items)) {
    for (const raw of decoded.deleted_items) {
      if (isRecord(raw) && typeof raw.id === "string" && typeof raw.deleted_at === "string") {
        tombstones.push({ id: raw.id, deleted_at: raw.deleted_at });
      }
    }
  }
  const completions: SyncCompletionSnapshot[] = [];
  if (Array.isArray(decoded.completions)) {
    for (const raw of decoded.completions) {
      if (
        isRecord(raw) &&
        typeof raw.item_id === "string" &&
        typeof raw.completed_date === "string" &&
        typeof raw.completed_at === "string"
      ) {
        completions.push({
          item_id: raw.item_id,
          completed_date: raw.completed_date,
          completed_at: raw.completed_at,
        });
      }
    }
  }

  await dbApplySyncSnapshot(items, [], completions, [], tombstones);
  return { itemCount: items.length, completionCount: completions.length };
}
