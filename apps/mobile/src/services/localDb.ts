import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";

import type {
  AnalyticsResponse,
  DayActivityDetail,
  DayActivityItem,
  HeatmapDay,
  ItemCreateRequest,
  ItemListResponse,
  ItemResponse,
  ItemType,
  ItemUpdateRequest,
  RepeatFrequency,
  WeeklyBar,
} from "../types/api";
import { toLocalDateKey } from "../utils/calendarUtils";
import { getDeviceTimezone } from "../utils/dateUtils";
import {
  isOneTimeDoneExpired,
  ONE_TIME_DONE_RETENTION_DAYS,
} from "../utils/taskRetention";

interface ItemRow {
  id: string;
  item_type: string;
  title: string;
  timezone: string;
  provider_used: string | null;
  is_all_day: number;
  event_start: string | null;
  event_end: string | null;
  venue: string | null;
  notes: string | null;
  charge_date: string | null;
  cancel_url: string | null;
  alert_lead_hours?: number | null;
  is_canceled: number;
  is_completed: number;
  linked_event_id: string | null;
  linked_task_id?: string | null;
  deadline_at?: string | null;
  time_limit_minutes?: number | null;
  repeat_frequency: string;
  repeat_interval: number;
  repeat_until: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface DeletedItemRecord extends ItemResponse {
  deleted_at: string;
}

interface CompletionRow {
  item_id: string;
  completed_date: string;
}

interface AnalyticsItemRow {
  id: string;
  item_type: string;
  title: string;
  event_start: string | null;
  is_canceled: number;
  is_completed: number;
  repeat_frequency: string;
  repeat_interval: number;
  repeat_until: string | null;
  created_at: string;
  deleted_at: string | null;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let lastResetSyncDateYmd: string | null = null;
let lastPruneDateYmd: string | null = null;

export async function warmupLocalDb(): Promise<void> {
  await getDb();
}

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("dropdate.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS captured_items (
          id TEXT PRIMARY KEY NOT NULL,
          item_type TEXT NOT NULL,
          title TEXT NOT NULL,
          timezone TEXT NOT NULL,
          provider_used TEXT,
          is_all_day INTEGER NOT NULL DEFAULT 0,
          event_start TEXT,
          event_end TEXT,
          venue TEXT,
          notes TEXT,
          charge_date TEXT,
          cancel_url TEXT,
          alert_lead_hours INTEGER NOT NULL DEFAULT 48,
          is_canceled INTEGER NOT NULL DEFAULT 0,
          is_completed INTEGER NOT NULL DEFAULT 0,
          linked_event_id TEXT,
          linked_task_id TEXT,
          deadline_at TEXT,
          time_limit_minutes INTEGER,
          repeat_frequency TEXT NOT NULL DEFAULT 'none',
          repeat_interval INTEGER NOT NULL DEFAULT 1,
          repeat_until TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE TABLE IF NOT EXISTS task_completions (
          id TEXT PRIMARY KEY NOT NULL,
          item_id TEXT NOT NULL,
          completed_date TEXT NOT NULL,
          completed_at TEXT NOT NULL,
          UNIQUE(item_id, completed_date)
        );
        CREATE TABLE IF NOT EXISTS deleted_items (
          id TEXT PRIMARY KEY NOT NULL,
          deleted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_completions_date ON task_completions(completed_date);
        CREATE INDEX IF NOT EXISTS idx_completions_item ON task_completions(item_id);
        CREATE INDEX IF NOT EXISTS idx_items_created_at ON captured_items(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_items_type ON captured_items(item_type);
      `);
      try {
        await db.execAsync(
          "ALTER TABLE captured_items ADD COLUMN alert_lead_hours INTEGER NOT NULL DEFAULT 48",
        );
      } catch {
        // Column already exists on upgraded local databases.
      }
      for (const ddl of [
        "ALTER TABLE captured_items ADD COLUMN linked_task_id TEXT",
        "ALTER TABLE captured_items ADD COLUMN deadline_at TEXT",
        "ALTER TABLE captured_items ADD COLUMN time_limit_minutes INTEGER",
        "ALTER TABLE captured_items ADD COLUMN deleted_at TEXT",
      ]) {
        try {
          await db.execAsync(ddl);
        } catch {
          // Column already exists on upgraded local databases.
        }
      }
      // Indexes created after column migrations so upgrades from older schemas succeed cleanly.
      await db.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_items_updated_at ON captured_items(updated_at);
        CREATE INDEX IF NOT EXISTS idx_items_deleted_at ON captured_items(deleted_at);
        CREATE INDEX IF NOT EXISTS idx_completions_completed_at ON task_completions(completed_at);
      `);
      return db;
    })();
  }
  return dbPromise;
}

function rowToItemResponse(row: ItemRow): ItemResponse {
  return {
    id: row.id,
    item_type: row.item_type as ItemType,
    title: row.title,
    timezone: row.timezone,
    provider_used: row.provider_used,
    is_all_day: row.is_all_day === 1,
    event_start: row.event_start,
    event_end: row.event_end,
    venue: row.venue,
    notes: row.notes,
    charge_date: row.charge_date,
    cancel_url: row.cancel_url,
    alert_lead_hours:
      typeof row.alert_lead_hours === "number" && row.alert_lead_hours >= 1
        ? row.alert_lead_hours
        : 48,
    is_canceled: row.is_canceled === 1,
    is_completed: row.is_completed === 1,
    linked_event_id: row.linked_event_id,
    linked_task_id: row.linked_task_id ?? null,
    deadline_at: row.deadline_at ?? null,
    time_limit_minutes:
      typeof row.time_limit_minutes === "number" && row.time_limit_minutes > 0
        ? row.time_limit_minutes
        : null,
    repeat_frequency: row.repeat_frequency as RepeatFrequency,
    repeat_interval: row.repeat_interval,
    repeat_until: row.repeat_until,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function parseYmd(ymd: string): Date | null {
  const parts = ymd.split("-");
  if (parts.length !== 3) {
    return null;
  }
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return null;
  }
  return new Date(y, m, d);
}

function isoWeekKey(date: Date): string {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${weekNo}`;
}

export function isInSameCompletionCycle(
  freq: RepeatFrequency,
  interval: number,
  completedOnYmd: string,
  todayYmd: string,
): boolean {
  const completed = parseYmd(completedOnYmd);
  const today = parseYmd(todayYmd);
  if (!completed || !today) {
    return true;
  }
  const diffDays = Math.floor((today.getTime() - completed.getTime()) / 86400000);
  if (diffDays <= 0) {
    return true;
  }
  const safeInterval = Math.max(1, interval);
  if (freq === "daily") {
    return diffDays < safeInterval;
  }
  if (freq === "weekly") {
    if (safeInterval === 1) {
      return isoWeekKey(today) === isoWeekKey(completed);
    }
    return diffDays < 7 * safeInterval;
  }
  if (freq === "monthly") {
    const monthDiff =
      (today.getFullYear() - completed.getFullYear()) * 12 +
      (today.getMonth() - completed.getMonth());
    return monthDiff < safeInterval;
  }
  if (freq === "yearly") {
    return today.getFullYear() - completed.getFullYear() < safeInterval;
  }
  return true;
}

function normalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (["unknown", "n/a", "na", "none", "null", "-"].includes(lower)) {
    return null;
  }
  return trimmed.includes("://") ? trimmed : `https://${trimmed}`;
}

async function syncRecurringTaskResets(
  db: SQLite.SQLiteDatabase,
  items: ItemResponse[],
): Promise<ItemResponse[]> {
  const candidates = items.filter(
    (item) =>
      item.item_type === "task" &&
      item.is_completed &&
      item.repeat_frequency !== "none",
  );
  if (candidates.length === 0) {
    return items;
  }

  const todayYmd = toLocalDateKey(new Date());
  if (lastResetSyncDateYmd === todayYmd) {
    return items;
  }
  const compRows = await db.getAllAsync<CompletionRow>(
    "SELECT item_id, completed_date FROM task_completions",
  );
  const latestByItem = new Map<string, string>();
  for (const row of compRows) {
    const prev = latestByItem.get(row.item_id);
    if (!prev || row.completed_date > prev) {
      latestByItem.set(row.item_id, row.completed_date);
    }
  }

  const nowIso = new Date().toISOString();
  const resetIds = new Set<string>();
  for (const item of candidates) {
    const completedOn =
      latestByItem.get(item.id) ?? toLocalDateKey(new Date(item.updated_at));
    if (
      !isInSameCompletionCycle(
        item.repeat_frequency,
        item.repeat_interval,
        completedOn,
        todayYmd,
      )
    ) {
      await db.runAsync(
        "UPDATE captured_items SET is_completed = 0, updated_at = ? WHERE id = ?",
        nowIso,
        item.id,
      );
      resetIds.add(item.id);
    }
  }

  lastResetSyncDateYmd = todayYmd;
  if (resetIds.size === 0) {
    return items;
  }
  return items.map((item) =>
    resetIds.has(item.id)
      ? { ...item, is_completed: false, updated_at: nowIso }
      : item,
  );
}

/**
 * Soft-deletes completed one-time tasks older than 30 days so the One-Time Done
 * section stays clean while preserving `captured_items` metadata and all
 * `task_completions` records for the Activity Heatmap and analytics history.
 */
async function pruneExpiredOneTimeDoneTasks(
  db: SQLite.SQLiteDatabase,
  items: ItemResponse[],
): Promise<ItemResponse[]> {
  const candidates = items.filter(
    (item) =>
      item.item_type === "task" &&
      item.is_completed &&
      item.repeat_frequency === "none",
  );
  if (candidates.length === 0) {
    return items;
  }

  const todayYmd = toLocalDateKey(new Date());
  if (lastPruneDateYmd === todayYmd) {
    return items;
  }

  const compRows = await db.getAllAsync<CompletionRow>(
    "SELECT item_id, completed_date FROM task_completions",
  );
  const latestByItem = new Map<string, string>();
  for (const row of compRows) {
    const prev = latestByItem.get(row.item_id);
    if (!prev || row.completed_date > prev) {
      latestByItem.set(row.item_id, row.completed_date);
    }
  }

  const expiredIds = new Set<string>();
  for (const item of candidates) {
    const completedOn =
      latestByItem.get(item.id) ?? toLocalDateKey(new Date(item.updated_at));
    if (isOneTimeDoneExpired(completedOn, todayYmd, ONE_TIME_DONE_RETENTION_DAYS)) {
      expiredIds.add(item.id);
    }
  }

  if (expiredIds.size > 0) {
    const nowIso = new Date().toISOString();
    await db.withTransactionAsync(async () => {
      for (const itemId of expiredIds) {
        await db.runAsync(
          "UPDATE captured_items SET linked_task_id = NULL WHERE linked_task_id = ?",
          itemId,
        );
        await db.runAsync(
          "UPDATE captured_items SET deleted_at = ?, updated_at = ? WHERE id = ?",
          nowIso,
          nowIso,
          itemId,
        );
        await db.runAsync(
          "INSERT OR REPLACE INTO deleted_items (id, deleted_at) VALUES (?, ?)",
          itemId,
          nowIso,
        );
      }
    });
  }

  lastPruneDateYmd = todayYmd;
  if (expiredIds.size === 0) {
    return items;
  }
  return items.filter((item) => !expiredIds.has(item.id));
}

export async function dbListItems(params?: {
  itemType?: ItemType;
  includeCanceled?: boolean;
}): Promise<ItemListResponse> {
  const db = await getDb();
  const clauses: string[] = ["deleted_at IS NULL"];
  const args: (string | number)[] = [];

  if (params?.itemType) {
    clauses.push("item_type = ?");
    args.push(params.itemType);
  }
  if (params?.includeCanceled === false) {
    clauses.push("is_canceled = 0");
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await db.getAllAsync<ItemRow>(
    `SELECT * FROM captured_items ${whereSql} ORDER BY created_at DESC`,
    ...args,
  );
  const resetSynced = await syncRecurringTaskResets(db, rows.map(rowToItemResponse));
  const mapped = await pruneExpiredOneTimeDoneTasks(db, resetSynced);
  return { items: mapped, total: mapped.length };
}

export async function dbGetItem(itemId: string): Promise<ItemResponse> {
  const db = await getDb();
  const row = await db.getFirstAsync<ItemRow>(
    "SELECT * FROM captured_items WHERE id = ? AND deleted_at IS NULL",
    itemId,
  );
  if (!row) {
    throw new Error("Item not found.");
  }
  const [synced] = await syncRecurringTaskResets(db, [rowToItemResponse(row)]);
  return synced;
}

function buildNewRow(
  payload: ItemCreateRequest,
  providerUsed: string | null = null,
): ItemResponse {
  const title = payload.title.trim();
  if (!title) {
    throw new Error("Title must not be blank.");
  }
  const nowIso = new Date().toISOString();
  const repeatFreq: RepeatFrequency = payload.repeat_frequency ?? "none";
  const repeatInterval = repeatFreq === "none" ? 1 : Math.max(1, payload.repeat_interval ?? 1);
  const repeatUntil = repeatFreq === "none" ? null : payload.repeat_until ?? null;

  return {
    id: Crypto.randomUUID(),
    item_type: payload.item_type,
    title,
    timezone: payload.timezone || getDeviceTimezone(),
    provider_used: providerUsed,
    is_all_day: payload.is_all_day,
    event_start: payload.event_start ?? null,
    event_end: payload.event_end ?? null,
    venue: payload.venue?.trim() ? payload.venue.trim() : null,
    notes: payload.notes?.trim() ? payload.notes.trim() : null,
    charge_date: payload.charge_date ?? null,
    cancel_url: normalizeUrl(payload.cancel_url),
    alert_lead_hours: Math.max(1, Math.min(2160, payload.alert_lead_hours ?? 48)),
    is_canceled: payload.is_canceled ?? false,
    is_completed: payload.is_completed ?? false,
    linked_event_id: payload.item_type === "task" ? payload.linked_event_id ?? null : null,
    linked_task_id:
      payload.item_type === "task" && !payload.linked_event_id
        ? payload.linked_task_id ?? null
        : null,
    deadline_at: payload.item_type === "task" ? payload.deadline_at ?? null : null,
    time_limit_minutes:
      payload.item_type === "task" &&
      typeof payload.time_limit_minutes === "number" &&
      payload.time_limit_minutes >= 1
        ? Math.min(1440, Math.round(payload.time_limit_minutes))
        : null,
    repeat_frequency: repeatFreq,
    repeat_interval: repeatInterval,
    repeat_until: repeatUntil,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

async function insertItemRow(db: SQLite.SQLiteDatabase, item: ItemResponse): Promise<void> {
  await db.runAsync(
    `INSERT INTO captured_items (
      id, item_type, title, timezone, provider_used, is_all_day,
      event_start, event_end, venue, notes, charge_date, cancel_url,
      alert_lead_hours, is_canceled, is_completed, linked_event_id,
      linked_task_id, deadline_at, time_limit_minutes,
      repeat_frequency, repeat_interval, repeat_until,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    item.id,
    item.item_type,
    item.title,
    item.timezone,
    item.provider_used,
    item.is_all_day ? 1 : 0,
    item.event_start,
    item.event_end,
    item.venue,
    item.notes,
    item.charge_date,
    item.cancel_url,
    item.alert_lead_hours,
    item.is_canceled ? 1 : 0,
    item.is_completed ? 1 : 0,
    item.linked_event_id,
    item.linked_task_id,
    item.deadline_at,
    item.time_limit_minutes,
    item.repeat_frequency,
    item.repeat_interval,
    item.repeat_until,
    item.created_at,
    item.updated_at,
  );
}

export async function dbCreateItem(
  payload: ItemCreateRequest,
  providerUsed: string | null = null,
): Promise<ItemResponse> {
  const db = await getDb();
  const item = buildNewRow(payload, providerUsed);
  await insertItemRow(db, item);
  if ((item.item_type === "task" || item.item_type === "event") && item.is_completed) {
    const todayYmd = toLocalDateKey(new Date());
    let completionYmd = todayYmd;
    if (item.item_type === "event" && item.event_start) {
      const parsedStart = new Date(item.event_start);
      if (!Number.isNaN(parsedStart.getTime())) {
        completionYmd = toLocalDateKey(parsedStart);
      }
    }
    await db.runAsync(
      "INSERT OR IGNORE INTO task_completions (id, item_id, completed_date, completed_at) VALUES (?, ?, ?, ?)",
      Crypto.randomUUID(),
      item.id,
      completionYmd,
      item.created_at,
    );
  }
  return item;
}

export async function dbCreateItemsBatch(
  payloads: ItemCreateRequest[],
  providerUsed: string | null = null,
): Promise<ItemListResponse> {
  const db = await getDb();
  const created: ItemResponse[] = [];
  await db.withTransactionAsync(async () => {
    for (const payload of payloads) {
      const item = buildNewRow(payload, providerUsed);
      await insertItemRow(db, item);
      created.push(item);
    }
  });
  return { items: created, total: created.length };
}

export async function dbUpdateItem(
  itemId: string,
  payload: ItemUpdateRequest,
): Promise<ItemResponse> {
  const db = await getDb();
  const current = await dbGetItem(itemId);
  const nextType = payload.item_type ?? current.item_type;
  const nextRepeatFreq = payload.repeat_frequency ?? current.repeat_frequency;
  const nextRepeatInterval =
    nextRepeatFreq === "none"
      ? 1
      : Math.max(1, payload.repeat_interval ?? current.repeat_interval);
  const nextRepeatUntil =
    nextRepeatFreq === "none"
      ? null
      : payload.repeat_until !== undefined
        ? payload.repeat_until
        : current.repeat_until;

  let nextEventStart =
    payload.event_start !== undefined ? payload.event_start : current.event_start;
  let nextChargeDate =
    payload.charge_date !== undefined ? payload.charge_date : current.charge_date;

  if (
    (current.item_type === "event" || current.item_type === "task") &&
    nextType === "kill_switch" &&
    !nextChargeDate
  ) {
    nextChargeDate = nextEventStart;
  } else if (
    current.item_type === "kill_switch" &&
    (nextType === "event" || nextType === "task") &&
    !nextEventStart
  ) {
    nextEventStart = nextChargeDate;
  }

  const nextTitle =
    payload.title !== undefined ? payload.title.trim() : current.title;
  if (!nextTitle) {
    throw new Error("Title must not be blank.");
  }

  const updated: ItemResponse = {
    ...current,
    item_type: nextType,
    title: nextTitle,
    timezone: payload.timezone ?? current.timezone,
    is_all_day: payload.is_all_day ?? current.is_all_day,
    event_start: nextEventStart,
    event_end: payload.event_end !== undefined ? payload.event_end : current.event_end,
    venue:
      payload.venue !== undefined
        ? payload.venue?.trim() || null
        : current.venue,
    notes:
      payload.notes !== undefined
        ? payload.notes?.trim() || null
        : current.notes,
    charge_date: nextChargeDate,
    cancel_url:
      payload.cancel_url !== undefined
        ? normalizeUrl(payload.cancel_url)
        : current.cancel_url,
    alert_lead_hours:
      payload.alert_lead_hours !== undefined
        ? Math.max(1, Math.min(2160, payload.alert_lead_hours))
        : current.alert_lead_hours,
    is_canceled: payload.is_canceled ?? current.is_canceled,
    is_completed: payload.is_completed ?? current.is_completed,
    linked_event_id:
      nextType === "task"
        ? payload.linked_event_id !== undefined
          ? payload.linked_event_id
          : payload.linked_task_id
            ? null
            : current.linked_event_id
        : null,
    linked_task_id:
      nextType === "task"
        ? payload.linked_task_id !== undefined
          ? payload.linked_task_id === itemId
            ? null
            : payload.linked_task_id
          : payload.linked_event_id
            ? null
            : current.linked_task_id
        : null,
    deadline_at:
      nextType === "task"
        ? payload.deadline_at !== undefined
          ? payload.deadline_at
          : current.deadline_at
        : null,
    time_limit_minutes:
      nextType === "task"
        ? payload.time_limit_minutes !== undefined
          ? typeof payload.time_limit_minutes === "number" && payload.time_limit_minutes >= 1
            ? Math.min(1440, Math.round(payload.time_limit_minutes))
            : null
          : current.time_limit_minutes
        : null,
    repeat_frequency: nextRepeatFreq,
    repeat_interval: nextRepeatInterval,
    repeat_until: nextRepeatUntil,
    updated_at: new Date().toISOString(),
  };

  await db.runAsync(
    `UPDATE captured_items SET
      item_type = ?, title = ?, timezone = ?, is_all_day = ?,
      event_start = ?, event_end = ?, venue = ?, notes = ?,
      charge_date = ?, cancel_url = ?, alert_lead_hours = ?, is_canceled = ?, is_completed = ?,
      linked_event_id = ?, linked_task_id = ?, deadline_at = ?, time_limit_minutes = ?,
      repeat_frequency = ?, repeat_interval = ?,
      repeat_until = ?, updated_at = ?
    WHERE id = ?`,
    updated.item_type,
    updated.title,
    updated.timezone,
    updated.is_all_day ? 1 : 0,
    updated.event_start,
    updated.event_end,
    updated.venue,
    updated.notes,
    updated.charge_date,
    updated.cancel_url,
    updated.alert_lead_hours,
    updated.is_canceled ? 1 : 0,
    updated.is_completed ? 1 : 0,
    updated.linked_event_id,
    updated.linked_task_id,
    updated.deadline_at,
    updated.time_limit_minutes,
    updated.repeat_frequency,
    updated.repeat_interval,
    updated.repeat_until,
    updated.updated_at,
    itemId,
  );

  if (
    (updated.item_type === "task" || updated.item_type === "event") &&
    updated.is_completed !== current.is_completed
  ) {
    const todayYmd = toLocalDateKey(new Date());
    let newCompletionYmd = todayYmd;
    if (updated.item_type === "event" && updated.event_start) {
      const parsedStart = new Date(updated.event_start);
      if (!Number.isNaN(parsedStart.getTime())) {
        newCompletionYmd = toLocalDateKey(parsedStart);
      }
    }
    let prevCompletionYmd = todayYmd;
    if (current.item_type === "event" && current.event_start) {
      const parsedPrev = new Date(current.event_start);
      if (!Number.isNaN(parsedPrev.getTime())) {
        prevCompletionYmd = toLocalDateKey(parsedPrev);
      }
    }
    if (updated.is_completed) {
      await db.runAsync(
        "INSERT OR IGNORE INTO task_completions (id, item_id, completed_date, completed_at) VALUES (?, ?, ?, ?)",
        Crypto.randomUUID(),
        updated.id,
        newCompletionYmd,
        updated.updated_at,
      );
    } else {
      if (updated.item_type === "task" && updated.repeat_frequency === "none") {
        await db.runAsync("DELETE FROM task_completions WHERE item_id = ?", updated.id);
      } else {
        await db.runAsync(
          "DELETE FROM task_completions WHERE item_id = ? AND completed_date = ?",
          updated.id,
          prevCompletionYmd,
        );
      }
    }
  } else if (
    updated.item_type === "event" &&
    current.item_type === "event" &&
    updated.is_completed &&
    current.event_start !== updated.event_start &&
    current.event_start &&
    updated.event_start
  ) {
    const oldDate = new Date(current.event_start);
    const newDate = new Date(updated.event_start);
    if (!Number.isNaN(oldDate.getTime()) && !Number.isNaN(newDate.getTime())) {
      const oldYmd = toLocalDateKey(oldDate);
      const newYmd = toLocalDateKey(newDate);
      if (oldYmd !== newYmd) {
        await db.runAsync(
          "DELETE FROM task_completions WHERE item_id = ? AND completed_date = ?",
          updated.id,
          oldYmd,
        );
        await db.runAsync(
          "INSERT OR IGNORE INTO task_completions (id, item_id, completed_date, completed_at) VALUES (?, ?, ?, ?)",
          Crypto.randomUUID(),
          updated.id,
          newYmd,
          updated.updated_at,
        );
      }
    }
  }

  return updated;
}

export async function dbDeleteItem(itemId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE captured_items SET linked_event_id = NULL WHERE linked_event_id = ?",
      itemId,
    );
    await db.runAsync(
      "UPDATE captured_items SET linked_task_id = NULL WHERE linked_task_id = ?",
      itemId,
    );
    await db.runAsync(
      "UPDATE captured_items SET deleted_at = ?, updated_at = ? WHERE id = ?",
      nowIso,
      nowIso,
      itemId,
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO deleted_items (id, deleted_at) VALUES (?, ?)",
      itemId,
      nowIso,
    );
  });
}

export async function dbDeleteItemsBulk(itemIds: string[]): Promise<{ deleted_count: number }> {
  if (itemIds.length === 0) {
    return { deleted_count: 0 };
  }
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const itemId of itemIds) {
      await db.runAsync(
        "UPDATE captured_items SET linked_event_id = NULL WHERE linked_event_id = ?",
        itemId,
      );
      await db.runAsync(
        "UPDATE captured_items SET linked_task_id = NULL WHERE linked_task_id = ?",
        itemId,
      );
      await db.runAsync(
        "UPDATE captured_items SET deleted_at = ?, updated_at = ? WHERE id = ?",
        nowIso,
        nowIso,
        itemId,
      );
      await db.runAsync(
        "INSERT OR REPLACE INTO deleted_items (id, deleted_at) VALUES (?, ?)",
        itemId,
        nowIso,
      );
    }
  });
  return { deleted_count: itemIds.length };
}

export async function dbListDeletedItems(): Promise<DeletedItemRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ItemRow>(
    "SELECT * FROM captured_items WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC",
  );
  return rows.map((row) => ({
    ...rowToItemResponse(row),
    deleted_at: row.deleted_at ?? row.updated_at,
  }));
}

export async function dbRestoreItem(itemId: string): Promise<ItemResponse> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE captured_items SET deleted_at = NULL, updated_at = ? WHERE id = ?",
      nowIso,
      itemId,
    );
    await db.runAsync("DELETE FROM deleted_items WHERE id = ?", itemId);
  });
  lastResetSyncDateYmd = null;
  lastPruneDateYmd = null;
  return dbGetItem(itemId);
}

export async function dbRestoreItemsBulk(
  itemIds: string[],
): Promise<{ restored_count: number }> {
  if (itemIds.length === 0) {
    return { restored_count: 0 };
  }
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const itemId of itemIds) {
      await db.runAsync(
        "UPDATE captured_items SET deleted_at = NULL, updated_at = ? WHERE id = ?",
        nowIso,
        itemId,
      );
      await db.runAsync("DELETE FROM deleted_items WHERE id = ?", itemId);
    }
  });
  lastResetSyncDateYmd = null;
  lastPruneDateYmd = null;
  return { restored_count: itemIds.length };
}

export interface SyncCompletionSnapshot {
  item_id: string;
  completed_date: string;
  completed_at: string;
}

export interface SyncTombstoneSnapshot {
  id: string;
  deleted_at: string;
}

export interface OfflineBackupPayload {
  app: "before48";
  version: 1;
  exported_at: string;
  items: ItemResponse[];
  deleted_items: SyncTombstoneSnapshot[];
  completions: SyncCompletionSnapshot[];
}

export async function dbExportSyncSnapshot(since?: string | null): Promise<{
  since: string | null;
  items: ItemResponse[];
  deleted_item_ids: string[];
  deleted_items: SyncTombstoneSnapshot[];
  completions: SyncCompletionSnapshot[];
}> {
  const db = await getDb();
  // Apply a 2-minute safety overlap so minor phone/server clock skew never skips pushing new items.
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  const effectiveSince = !Number.isNaN(sinceMs)
    ? new Date(sinceMs - 120_000).toISOString()
    : null;
  const [itemRows, deletedRows, compRows] = await Promise.all([
    effectiveSince
      ? db.getAllAsync<ItemRow>(
          "SELECT * FROM captured_items WHERE deleted_at IS NULL AND updated_at >= ?",
          effectiveSince,
        )
      : db.getAllAsync<ItemRow>("SELECT * FROM captured_items WHERE deleted_at IS NULL"),
    db.getAllAsync<SyncTombstoneSnapshot>("SELECT id, deleted_at FROM deleted_items"),
    effectiveSince
      ? db.getAllAsync<{ item_id: string; completed_date: string; completed_at: string }>(
          "SELECT item_id, completed_date, completed_at FROM task_completions WHERE completed_at >= ?",
          effectiveSince,
        )
      : db.getAllAsync<{ item_id: string; completed_date: string; completed_at: string }>(
          "SELECT item_id, completed_date, completed_at FROM task_completions",
        ),
  ]);
  return {
    since: since ?? null,
    items: itemRows.map(rowToItemResponse),
    deleted_item_ids: deletedRows.map((r) => r.id),
    deleted_items: deletedRows,
    completions: compRows,
  };
}

export async function dbApplySyncSnapshot(
  remoteItems: ItemResponse[],
  deletedItemIds: string[],
  remoteCompletions: SyncCompletionSnapshot[],
  acknowledgedDeletedIds?: string[],
  remoteTombstones?: SyncTombstoneSnapshot[],
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    const localMetaRows = await db.getAllAsync<{ id: string; updated_at: string }>(
      "SELECT id, updated_at FROM captured_items",
    );
    const localUpdatedMsById = new Map<string, number>();
    for (const row of localMetaRows) {
      const ms = Date.parse(row.updated_at);
      if (!Number.isNaN(ms)) {
        localUpdatedMsById.set(row.id, ms);
      }
    }

    const tombstoneById = new Map<string, string>();
    for (const delId of deletedItemIds) {
      tombstoneById.set(delId, nowIso);
    }
    if (remoteTombstones) {
      for (const tomb of remoteTombstones) {
        tombstoneById.set(tomb.id, tomb.deleted_at);
      }
    }

    for (const [delId, deletedAtIso] of tombstoneById.entries()) {
      const localMs = localUpdatedMsById.get(delId);
      const delMs = Date.parse(deletedAtIso);
      // Do not let an older remote tombstone overwrite a newer local edit
      if (localMs !== undefined && !Number.isNaN(delMs) && localMs > delMs) {
        continue;
      }
      await db.runAsync(
        `UPDATE captured_items
         SET deleted_at = COALESCE(deleted_at, ?),
             updated_at = CASE WHEN deleted_at IS NULL OR ? > updated_at THEN ? ELSE updated_at END
         WHERE id = ?`,
        deletedAtIso,
        deletedAtIso,
        deletedAtIso,
        delId,
      );
      if (!Number.isNaN(delMs)) {
        localUpdatedMsById.set(delId, delMs);
      }
    }
    if (acknowledgedDeletedIds) {
      for (const ackId of acknowledgedDeletedIds) {
        await db.runAsync("DELETE FROM deleted_items WHERE id = ?", ackId);
      }
    } else {
      await db.runAsync("DELETE FROM deleted_items");
    }

    for (const item of remoteItems) {
      const localMs = localUpdatedMsById.get(item.id);
      const remoteMs = Date.parse(item.updated_at);
      if (localMs !== undefined && !Number.isNaN(remoteMs) && localMs > remoteMs) {
        continue;
      }
      await db.runAsync(
        `INSERT OR REPLACE INTO captured_items (
          id, item_type, title, timezone, provider_used, is_all_day,
          event_start, event_end, venue, notes, charge_date, cancel_url,
          alert_lead_hours, is_canceled, is_completed, linked_event_id,
          linked_task_id, deadline_at, time_limit_minutes,
          repeat_frequency, repeat_interval, repeat_until,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        item.id,
        item.item_type,
        item.title,
        item.timezone,
        item.provider_used,
        item.is_all_day ? 1 : 0,
        item.event_start,
        item.event_end,
        item.venue,
        item.notes,
        item.charge_date,
        item.cancel_url,
        item.alert_lead_hours,
        item.is_canceled ? 1 : 0,
        item.is_completed ? 1 : 0,
        item.linked_event_id,
        item.linked_task_id,
        item.deadline_at,
        item.time_limit_minutes,
        item.repeat_frequency,
        item.repeat_interval,
        item.repeat_until,
        item.created_at,
        item.updated_at,
      );
    }

    for (const comp of remoteCompletions) {
      await db.runAsync(
        "INSERT OR IGNORE INTO task_completions (id, item_id, completed_date, completed_at) VALUES (?, ?, ?, ?)",
        Crypto.randomUUID(),
        comp.item_id,
        comp.completed_date,
        comp.completed_at,
      );
    }
  });
  lastResetSyncDateYmd = null;
  lastPruneDateYmd = null;
}

function heatLevel(count: number): number {
  if (count <= 0) {
    return 0;
  }
  if (count === 1) {
    return 1;
  }
  if (count <= 3) {
    return 2;
  }
  if (count <= 5) {
    return 3;
  }
  return 4;
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function toLocalMidnight(iso: string | null): Date | null {
  if (!iso) {
    return null;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function diffCalendarDays(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

export async function dbGetAnalytics(): Promise<AnalyticsResponse> {
  const db = await getDb();
  const [itemRows, compRows] = await Promise.all([
    db.getAllAsync<AnalyticsItemRow>(
      `SELECT id, item_type, title, event_start, is_canceled, is_completed,
              repeat_frequency, repeat_interval, repeat_until, created_at, deleted_at
       FROM captured_items`,
    ),
    db.getAllAsync<CompletionRow>("SELECT item_id, completed_date FROM task_completions"),
  ]);

  const validItemIds = new Set<string>(itemRows.map((row) => row.id));
  const countsByDate = new Map<string, number>();
  const completionKeySet = new Set<string>();
  const completionDatesByItem = new Map<string, Set<string>>();
  let totalValidCompletions = 0;
  for (const row of compRows) {
    if (!validItemIds.has(row.item_id)) {
      continue;
    }
    totalValidCompletions += 1;
    countsByDate.set(row.completed_date, (countsByDate.get(row.completed_date) ?? 0) + 1);
    completionKeySet.add(`${row.item_id}|${row.completed_date}`);
    let set = completionDatesByItem.get(row.item_id);
    if (!set) {
      set = new Set<string>();
      completionDatesByItem.set(row.item_id, set);
    }
    set.add(row.completed_date);
  }

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayYmd = toLocalDateKey(todayMidnight);
  const yesterdayMidnight = new Date(todayMidnight);
  yesterdayMidnight.setDate(todayMidnight.getDate() - 1);
  const yesterdayYmd = toLocalDateKey(yesterdayMidnight);
  const doneToday = countsByDate.get(todayYmd) ?? 0;

  // Current streak (consecutive days ending today or yesterday with >= 1 completion)
  let streak = 0;
  const cursor = new Date(todayMidnight);
  if ((countsByDate.get(toLocalDateKey(cursor)) ?? 0) === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while ((countsByDate.get(toLocalDateKey(cursor)) ?? 0) > 0) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // 84-day (12-week) Mon–Sun aligned window ending on Sunday of this week.
  // Precompute all 84 day descriptors once instead of allocating 84×N Dates.
  const jsDay = todayMidnight.getDay();
  const daysUntilSunday = jsDay === 0 ? 0 : 7 - jsDay;
  const endSunday = new Date(todayMidnight);
  endSunday.setDate(todayMidnight.getDate() + daysUntilSunday);
  const startMonday = new Date(endSunday);
  startMonday.setDate(endSunday.getDate() - 83);
  const todayMs = todayMidnight.getTime();
  const windowDays = Array.from({ length: 84 }, (_, i) => {
    const date = new Date(startMonday);
    date.setDate(startMonday.getDate() + i);
    return {
      date,
      ms: date.getTime(),
      key: toLocalDateKey(date),
      year: date.getFullYear(),
      month: date.getMonth(),
      dayOfMonth: date.getDate(),
    };
  });

  const missedByDate = new Map<string, number>();
  const missedTaskReasons: Record<string, string> = {};
  const dayDetails: Record<string, DayActivityDetail> = {};
  const itemMetaById = new Map<string, DayActivityItem>();
  for (const row of itemRows) {
    itemMetaById.set(row.id, {
      id: row.id,
      title: row.title,
      item_type: row.item_type as ItemType,
      is_deleted: Boolean(row.deleted_at),
    });
  }
  const ensureDayDetail = (key: string): DayActivityDetail => {
    if (!dayDetails[key]) {
      dayDetails[key] = { done: [], missed: [] };
    }
    return dayDetails[key];
  };
  for (const row of compRows) {
    const meta = itemMetaById.get(row.item_id);
    if (meta) {
      ensureDayDetail(row.completed_date).done.push(meta);
    }
  }

  const nowMs = now.getTime();
  let upcomingEventsCount = 0;
  let activeKillSwitchesCount = 0;

  for (const item of itemRows) {
    const isDeleted = Boolean(item.deleted_at);
    if (item.item_type === "event" && item.event_start) {
      if (!isDeleted && item.is_completed === 0) {
        const startMs = new Date(item.event_start).getTime();
        if (!Number.isNaN(startMs) && startMs >= nowMs) {
          upcomingEventsCount += 1;
        }
      }
      continue;
    }
    if (item.item_type === "kill_switch") {
      if (!isDeleted && item.is_canceled === 0) {
        activeKillSwitchesCount += 1;
      }
      continue;
    }
    if (item.item_type !== "task") {
      continue;
    }

    const freq = item.repeat_frequency as RepeatFrequency;
    const interval = Math.max(1, item.repeat_interval || 1);
    const startDay = toLocalMidnight(item.event_start);
    const createdDay = toLocalMidnight(item.created_at) ?? todayMidnight;
    const untilDay = toLocalMidnight(item.repeat_until);
    const deletedDay = toLocalMidnight(item.deleted_at);
    const itemComps = completionDatesByItem.get(item.id);

    // Recurring habits start tracking on max(event_start, created_at) so brand-new habits
    // don't retroactively mark past weeks as missed.
    const trackStart =
      freq === "none"
        ? startDay ?? createdDay
        : startDay && startDay.getTime() > createdDay.getTime()
          ? startDay
          : createdDay;

    // Active missed status for the Tasks timeline "Broken Chain / Missed" section
    if (!isDeleted && item.is_completed === 0) {
      if (freq === "none" && startDay && startDay.getTime() < todayMidnight.getTime()) {
        const daysAgo = diffCalendarDays(todayMidnight, startDay);
        missedTaskReasons[item.id] =
          daysAgo === 1 ? "Missed yesterday" : `Overdue · ${daysAgo}d`;
      } else if (freq === "daily" && trackStart.getTime() < todayMidnight.getTime()) {
        const diffY = diffCalendarDays(yesterdayMidnight, trackStart);
        if (diffY >= 0 && diffY % interval === 0 && !completionKeySet.has(`${item.id}|${yesterdayYmd}`)) {
          missedTaskReasons[item.id] = "Missed yesterday";
        }
      } else if (freq === "weekly" && diffCalendarDays(todayMidnight, trackStart) >= 7 * interval) {
        let completedInLastCycle = false;
        if (itemComps) {
          for (let back = 1; back <= 7 * interval; back += 1) {
            const probe = new Date(todayMidnight);
            probe.setDate(todayMidnight.getDate() - back);
            if (itemComps.has(toLocalDateKey(probe))) {
              completedInLastCycle = true;
              break;
            }
          }
        }
        if (!completedInLastCycle) {
          missedTaskReasons[item.id] = "Missed last week";
        }
      }
    }

    // Populate historical missed counts per strictly past day in the 84-day window
    const trackStartMs = trackStart.getTime();
    const untilMs = untilDay ? untilDay.getTime() : null;
    const deletedMs = deletedDay ? deletedDay.getTime() : null;
    for (let i = 0; i < 84; i += 1) {
      const wd = windowDays[i];
      if (wd.ms >= todayMs) {
        break;
      }
      if (deletedMs !== null && wd.ms >= deletedMs) {
        break;
      }
      if (wd.ms < trackStartMs) {
        continue;
      }
      if (untilMs !== null && wd.ms > untilMs) {
        continue;
      }
      const key = wd.key;
      if (completionKeySet.has(`${item.id}|${key}`)) {
        continue;
      }
      const d = wd.date;

      let wasDue = false;
      if (freq === "none") {
        wasDue = item.is_completed === 0 && wd.ms === trackStartMs;
      } else if (freq === "daily") {
        wasDue = diffCalendarDays(d, trackStart) % interval === 0;
      } else if (freq === "weekly") {
        const delta = diffCalendarDays(d, trackStart);
        if (delta >= 7 * interval && delta % (7 * interval) === 0) {
          let doneInWeek = false;
          if (itemComps) {
            for (let b = 0; b < 7 * interval; b += 1) {
              const p = new Date(d);
              p.setDate(d.getDate() - b);
              if (itemComps.has(toLocalDateKey(p))) {
                doneInWeek = true;
                break;
              }
            }
          }
          wasDue = !doneInWeek;
        }
      } else if (freq === "monthly") {
        const monthDiff =
          (wd.year - trackStart.getFullYear()) * 12 +
          (wd.month - trackStart.getMonth());
        if (monthDiff >= interval && monthDiff % interval === 0 && wd.dayOfMonth === trackStart.getDate()) {
          let doneInMonth = false;
          if (itemComps) {
            const cycleStart = new Date(d);
            cycleStart.setMonth(cycleStart.getMonth() - interval);
            for (const compYmd of itemComps) {
              const compDate = parseYmd(compYmd);
              if (
                compDate &&
                compDate.getTime() >= cycleStart.getTime() &&
                compDate.getTime() <= wd.ms
              ) {
                doneInMonth = true;
                break;
              }
            }
          }
          wasDue = !doneInMonth;
        }
      } else if (freq === "yearly") {
        const yearDiff = wd.year - trackStart.getFullYear();
        if (
          yearDiff >= interval &&
          yearDiff % interval === 0 &&
          wd.month === trackStart.getMonth() &&
          wd.dayOfMonth === trackStart.getDate()
        ) {
          let doneInYear = false;
          if (itemComps) {
            const cycleStart = new Date(d);
            cycleStart.setFullYear(cycleStart.getFullYear() - interval);
            for (const compYmd of itemComps) {
              const compDate = parseYmd(compYmd);
              if (
                compDate &&
                compDate.getTime() >= cycleStart.getTime() &&
                compDate.getTime() <= wd.ms
              ) {
                doneInYear = true;
                break;
              }
            }
          }
          wasDue = !doneInYear;
        }
      }

      if (wasDue) {
        missedByDate.set(key, (missedByDate.get(key) ?? 0) + 1);
        ensureDayDetail(key).missed.push({
          id: item.id,
          title: item.title,
          item_type: "task",
          is_deleted: isDeleted,
        });
      }
    }
  }

  const heatmap: HeatmapDay[] = windowDays.map((wd) => {
    const count = countsByDate.get(wd.key) ?? 0;
    const missed = missedByDate.get(wd.key) ?? 0;
    return { date: wd.key, count, missed, level: heatLevel(count) };
  });

  // Last 7 days bar chart (Done vs. Missed)
  const weeklyBars: WeeklyBar[] = [];
  let done7 = 0;
  let missed7 = 0;
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(todayMidnight);
    d.setDate(todayMidnight.getDate() - offset);
    const key = toLocalDateKey(d);
    const completed = countsByDate.get(key) ?? 0;
    const missed = missedByDate.get(key) ?? 0;
    done7 += completed;
    missed7 += missed;
    weeklyBars.push({
      label: WEEKDAY_LABELS[d.getDay()],
      date: key,
      completed,
      missed,
    });
  }

  const weeklyCompletionRate =
    done7 + missed7 > 0 ? Math.round((done7 / (done7 + missed7)) * 100) : 100;

  return {
    done_today: doneToday,
    total_tasks_completed: totalValidCompletions,
    current_streak_days: streak,
    upcoming_events_count: upcomingEventsCount,
    active_kill_switches_count: activeKillSwitchesCount,
    missed_this_week: missed7,
    weekly_completion_rate: weeklyCompletionRate,
    missed_task_reasons: missedTaskReasons,
    day_details: dayDetails,
    heatmap,
    weekly_bars: weeklyBars,
  };
}
