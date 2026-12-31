import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { ItemResponse } from "../types/api";
import {
  computeDailyTasksSummarySchedule,
  computeEventReminderSchedule,
  computeKillSwitchSchedule,
  computeMissedRecapSchedule,
  computeTaskDeadlineSchedule,
  formatLeadTimeLabel,
} from "./notificationLogic";
import { getNotificationMap, setScheduledNotificationId } from "./secureStorage";

const KILL_SWITCH_CHANNEL_ID = "kill-switch-alerts";
const EVENT_REMINDER_CHANNEL_ID = "event-reminders";
const DAILY_TASK_CHANNEL_ID = "daily-task-reminders";
const FOCUS_TIMER_ONGOING_CHANNEL_ID = "focus-timer-ongoing";
const MISSED_RECAP_CHANNEL_ID = "missed-recap";
const DAILY_SUMMARY_KEY = "__daily_tasks_summary__";
const MISSED_RECAP_KEY = "__missed_recap__";
const ONGOING_TIMER_KEY = "__ongoing_focus_timer__";

export function configureForegroundNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureNotificationChannel(): Promise<void> {
  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync(KILL_SWITCH_CHANNEL_ID, {
        name: "Kill Switch Alerts",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#E11D48",
      });
      await Notifications.setNotificationChannelAsync(EVENT_REMINDER_CHANNEL_ID, {
        name: "Event Reminders (3 Days Before)",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
        lightColor: "#38BDF8",
      });
      await Notifications.setNotificationChannelAsync(DAILY_TASK_CHANNEL_ID, {
        name: "Daily Task Reset Reminders (6h Before)",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
        lightColor: "#E1DCC9",
      });
      await Notifications.setNotificationChannelAsync(MISSED_RECAP_CHANNEL_ID, {
        name: "Missed Yesterday Recap (9:00 AM)",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
        lightColor: "#FB7185",
      });
      await Notifications.setNotificationChannelAsync(FOCUS_TIMER_ONGOING_CHANNEL_ID, {
        name: "Active Focus Timer",
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        vibrationPattern: [],
        lightColor: "#E1DCC9",
      });
    } catch {
      // Expo Go on Android may reject channel creation; local scheduling works in standalone APKs.
    }
  }
}

export async function getNotificationPermissionGranted(): Promise<boolean> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    return existing.granted;
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  await ensureNotificationChannel();
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch {
    return false;
  }
}

export async function cancelItemNotification(itemId: string): Promise<void> {
  const map = await getNotificationMap();
  const existingId = map[itemId];
  if (existingId) {
    try {
      await Notifications.cancelScheduledNotificationAsync(existingId);
    } catch {
      // Ignore already-fired or unknown OS notification IDs.
    }
    await setScheduledNotificationId(itemId, null);
  }
}

export async function syncItemNotification(
  item: ItemResponse,
): Promise<"scheduled_48h" | "urgent" | "past_due" | "none" | "permission_denied"> {
  await cancelItemNotification(item.id);

  if (item.item_type === "event") {
    const eventPlan = computeEventReminderSchedule(item, new Date());
    if (eventPlan.kind === "none" || eventPlan.kind === "past_due") {
      return eventPlan.kind;
    }
    const granted = await requestNotificationPermission();
    if (!granted) {
      return "permission_denied";
    }
    const isThreeDays = eventPlan.kind === "scheduled_3d";
    const title = isThreeDays
      ? `Upcoming in 3 Days: ${item.title}`
      : `Upcoming Soon: ${item.title}`;
    const body = item.venue
      ? `${item.venue} — tap to view event details or export .ics.`
      : "Tap to view event details or export .ics.";
    try {
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: { itemId: item.id },
          sound: true,
          priority: Notifications.AndroidNotificationPriority.HIGH,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: eventPlan.triggerAt,
          channelId: EVENT_REMINDER_CHANNEL_ID,
        },
      });
      await setScheduledNotificationId(item.id, notificationId);
      return isThreeDays ? "scheduled_48h" : "urgent";
    } catch {
      return "permission_denied";
    }
  }

  if (item.item_type === "task") {
    const deadlinePlan = computeTaskDeadlineSchedule(item, new Date());
    if (deadlinePlan.kind === "none" || deadlinePlan.kind === "past_due") {
      return deadlinePlan.kind;
    }
    const granted = await requestNotificationPermission();
    if (!granted) {
      return "permission_denied";
    }
    const isUrgent = deadlinePlan.kind === "urgent";
    try {
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: isUrgent
            ? `Deadline Soon: ${item.title}`
            : `Task Deadline (24h): ${item.title}`,
          body: "Tap to open the task or start its focus timer.",
          data: { itemId: item.id },
          sound: true,
          priority: Notifications.AndroidNotificationPriority.HIGH,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: deadlinePlan.triggerAt,
          channelId: DAILY_TASK_CHANNEL_ID,
        },
      });
      await setScheduledNotificationId(item.id, notificationId);
      return isUrgent ? "urgent" : "scheduled_48h";
    } catch {
      return "permission_denied";
    }
  }

  const plan = computeKillSwitchSchedule(item, new Date());
  if (plan.kind === "none" || plan.kind === "past_due") {
    return plan.kind;
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    return "permission_denied";
  }

  const leadLabel = formatLeadTimeLabel(plan.leadHours);
  const isUrgent = plan.kind === "urgent";
  const title = isUrgent
    ? `Urgent: Cancel ${item.title} soon`
    : `Kill Switch (${leadLabel}): ${item.title}`;
  const body = isUrgent
    ? `Your trial or renewal charges in under ${leadLabel}. Tap to cancel now.`
    : `Renews in ${leadLabel}. Tap to open the cancellation link or mark canceled.`;

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: { itemId: item.id },
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: plan.triggerAt,
        channelId: KILL_SWITCH_CHANNEL_ID,
      },
    });

    await setScheduledNotificationId(item.id, notificationId);
    return plan.kind;
  } catch {
    return "permission_denied";
  }
}

function summarizeTitles(titles: string[], maxShown = 3): string {
  const shown = titles.slice(0, maxShown).join(", ");
  const extra = titles.length - maxShown;
  return extra > 0 ? `${shown} +${extra} more` : shown;
}

export async function syncMissedRecapReminder(items: ItemResponse[]): Promise<void> {
  await cancelItemNotification(MISSED_RECAP_KEY);
  const plan = computeMissedRecapSchedule(items, new Date());
  if (plan.kind !== "scheduled" || !plan.triggerAt) {
    return;
  }

  const granted = await getNotificationPermissionGranted();
  if (!granted) {
    return;
  }

  const taskCount = plan.missedTasks.length;
  const eventCount = plan.missedEvents.length;
  const total = taskCount + eventCount;
  const parts: string[] = [];
  if (taskCount > 0) {
    parts.push(`${taskCount} ${taskCount === 1 ? "task" : "tasks"}`);
  }
  if (eventCount > 0) {
    parts.push(`${eventCount} ${eventCount === 1 ? "event" : "events"}`);
  }

  const lines: string[] = [];
  if (taskCount > 0) {
    lines.push(`Tasks: ${summarizeTitles(plan.missedTasks.map((t) => t.title))}`);
  }
  if (eventCount > 0) {
    lines.push(
      `Events not marked Attended: ${summarizeTitles(plan.missedEvents.map((e) => e.title))}`,
    );
  }

  const single = total === 1 ? (plan.missedTasks[0] ?? plan.missedEvents[0]) : null;

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Missed Yesterday · ${parts.join(" & ")}`,
        body: `${lines.join("\n")}\nTap to review and get back on track.`,
        data: single ? { itemId: single.id } : { tab: "task" },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: plan.triggerAt,
        channelId: MISSED_RECAP_CHANNEL_ID,
      },
    });
    await setScheduledNotificationId(MISSED_RECAP_KEY, notificationId);
  } catch {
    // Non-blocking in Expo Go.
  }
}

/**
 * Re-checks all active Kill Switches, Events, and Task Deadlines against the
 * OS notification scheduler and silently restores any missing alerts (e.g.
 * items pulled via Cloud Sync, backup import, or dropped after an OS reboot).
 * Never prompts for permission; skips items that already have a pending alert.
 */
export async function syncAllScheduledItemNotifications(
  items: ItemResponse[],
): Promise<void> {
  const granted = await getNotificationPermissionGranted();
  if (!granted) {
    return;
  }

  let scheduledIds: Set<string>;
  try {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    scheduledIds = new Set(pending.map((req) => req.identifier));
  } catch {
    return;
  }

  const map = await getNotificationMap();
  const now = new Date();
  const activeItemIds = new Set<string>();

  for (const item of items) {
    activeItemIds.add(item.id);
    let shouldHaveAlert: boolean;
    if (item.item_type === "kill_switch") {
      const ksKind = computeKillSwitchSchedule(item, now).kind;
      shouldHaveAlert = ksKind === "scheduled_48h" || ksKind === "urgent";
    } else if (item.item_type === "event") {
      const evKind = computeEventReminderSchedule(item, now).kind;
      shouldHaveAlert = evKind === "scheduled_3d" || evKind === "soon";
    } else {
      const tkKind = computeTaskDeadlineSchedule(item, now).kind;
      shouldHaveAlert = tkKind === "scheduled_24h" || tkKind === "urgent";
    }

    const existingId = map[item.id];
    const hasPendingInOs = Boolean(existingId && scheduledIds.has(existingId));

    if (!shouldHaveAlert) {
      if (existingId) {
        await cancelItemNotification(item.id);
      }
      continue;
    }

    if (!hasPendingInOs) {
      await syncItemNotification(item);
    }
  }

  for (const key of Object.keys(map)) {
    if (
      key.startsWith("__") ||
      key.startsWith("timer_") ||
      activeItemIds.has(key)
    ) {
      continue;
    }
    await cancelItemNotification(key);
  }
}

export async function syncSummaryReminders(items: ItemResponse[]): Promise<void> {
  await syncAllScheduledItemNotifications(items);
  await syncDailyTasksReminder(items);
  await syncMissedRecapReminder(items);
}

export async function syncDailyTasksReminder(items: ItemResponse[]): Promise<void> {
  await cancelItemNotification(DAILY_SUMMARY_KEY);
  const plan = computeDailyTasksSummarySchedule(items, new Date());
  if (plan.kind !== "scheduled" || !plan.triggerAt) {
    return;
  }

  const granted = await getNotificationPermissionGranted();
  if (!granted) {
    return;
  }

  const count = plan.incompleteCount;
  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `6h Until Daily Reset · ${count} ${count === 1 ? "Task" : "Tasks"} Left`,
        body: "Finish your daily tasks before midnight to keep your streak alive.",
        data: { tab: "task" },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: plan.triggerAt,
        channelId: DAILY_TASK_CHANNEL_ID,
      },
    });
    await setScheduledNotificationId(DAILY_SUMMARY_KEY, notificationId);
  } catch {
    // Non-blocking in Expo Go.
  }
}

export async function showOngoingFocusTimerNotification(
  taskId: string,
  taskTitle: string,
  endsAt: Date,
): Promise<void> {
  await dismissOngoingFocusTimerNotification();
  const granted = await requestNotificationPermission();
  if (!granted) {
    return;
  }
  const endTimeLabel = endsAt.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Focusing: ${taskTitle}`,
        body: `Ends at ${endTimeLabel} · Tap to return to timer`,
        data: { itemId: taskId, openTimer: true },
        sticky: true,
        autoDismiss: false,
        sound: false,
      },
      trigger:
        Platform.OS === "android"
          ? { channelId: FOCUS_TIMER_ONGOING_CHANNEL_ID }
          : null,
    });
    await setScheduledNotificationId(ONGOING_TIMER_KEY, notificationId);
  } catch {
    // Non-blocking in Expo Go.
  }
}

export async function dismissOngoingFocusTimerNotification(): Promise<void> {
  const map = await getNotificationMap();
  const existingId = map[ONGOING_TIMER_KEY];
  if (existingId) {
    try {
      await Notifications.dismissNotificationAsync(existingId);
    } catch {
      // Ignore if already dismissed.
    }
    try {
      await Notifications.cancelScheduledNotificationAsync(existingId);
    } catch {
      // Ignore if already fired.
    }
    await setScheduledNotificationId(ONGOING_TIMER_KEY, null);
  }
}

export async function scheduleFocusTimerNotification(
  taskId: string,
  taskTitle: string,
  endsAt: Date,
): Promise<void> {
  const timerKey = `timer_${taskId}`;
  await cancelItemNotification(timerKey);
  const granted = await requestNotificationPermission();
  if (!granted) {
    return;
  }
  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Time's Up: ${taskTitle}`,
        body: "Your task timer finished and has been marked Done.",
        data: { itemId: taskId },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: endsAt,
        channelId: KILL_SWITCH_CHANNEL_ID,
      },
    });
    await setScheduledNotificationId(timerKey, notificationId);
  } catch {
    // Non-blocking in Expo Go.
  }
}

export async function cancelFocusTimerNotification(taskId: string): Promise<void> {
  await cancelItemNotification(`timer_${taskId}`);
}
