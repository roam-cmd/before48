import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { ItemResponse } from "../types/api";
import { computeKillSwitchSchedule } from "./notificationLogic";
import { getNotificationMap, setScheduledNotificationId } from "./secureStorage";

const KILL_SWITCH_CHANNEL_ID = "kill-switch-alerts";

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
    await Notifications.setNotificationChannelAsync(KILL_SWITCH_CHANNEL_ID, {
      name: "Kill Switch 48h Alerts",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#E11D48",
    });
  }
}

export async function getNotificationPermissionGranted(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  return existing.granted;
}

export async function requestNotificationPermission(): Promise<boolean> {
  await ensureNotificationChannel();
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted) {
    return true;
  }
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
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

  const plan = computeKillSwitchSchedule(item, new Date());
  if (plan.kind === "none" || plan.kind === "past_due") {
    return plan.kind;
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    return "permission_denied";
  }

  const isUrgent = plan.kind === "urgent";
  const title = isUrgent
    ? `Urgent: Cancel ${item.title} soon`
    : `48h Kill Switch: ${item.title}`;
  const body = isUrgent
    ? "Your trial or renewal charges in under 48 hours. Tap to cancel now."
    : "Renews in 48 hours. Tap to open the cancellation link or mark canceled.";

  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: { itemId: item.id },
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: plan.triggerAt,
      channelId: KILL_SWITCH_CHANNEL_ID,
    },
  });

  await setScheduledNotificationId(item.id, notificationId);
  return plan.kind;
}
