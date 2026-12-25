export const ONE_TIME_DONE_RETENTION_DAYS = 30;

function parseYmdToUtcDay(ymd: string): number | null {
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
  return Math.floor(Date.UTC(y, m, d) / 86_400_000);
}

/**
 * Returns true when a completed one-time task has exceeded the retention window
 * (default 30 calendar days) and should be pruned from the "One-Time Done" list.
 * Completion history remains in `task_completions` for the Activity Heatmap.
 */
export function isOneTimeDoneExpired(
  completedOnYmd: string,
  todayYmd: string,
  retentionDays: number = ONE_TIME_DONE_RETENTION_DAYS,
): boolean {
  const completedDay = parseYmdToUtcDay(completedOnYmd);
  const todayDay = parseYmdToUtcDay(todayYmd);
  if (completedDay === null || todayDay === null) {
    return false;
  }
  return todayDay - completedDay >= retentionDays;
}
