import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Calendar, type DateData } from "react-native-calendars";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  bulkDeleteItems,
  createItem,
  createItemsBatch,
  DropDateApiError,
  extractScreenshotPreview,
  getAnalytics,
  listItems,
  restoreItemsBulk,
  type ScreenshotAssetInput,
  updateItem,
} from "../api/client";
import { AnalyticsView } from "../components/AnalyticsView";
import { BatchReviewModal } from "../components/BatchReviewModal";
import { type ActiveTab, BottomNavBar } from "../components/BottomNavBar";
import { ConfirmModal, type ConfirmModalTone } from "../components/ConfirmModal";
import { ExtractionErrorBanner } from "../components/ExtractionErrorBanner";
import { FocusTimerModal } from "../components/FocusTimerModal";
import { ItemCard } from "../components/ItemCard";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import { TaskTimelineView } from "../components/TaskTimelineView";
import { ToastBanner, type ToastState } from "../components/ToastBanner";
import {
  type SpotlightKey,
  type SpotlightRect,
  TutorialOverlay,
} from "../components/TutorialOverlay";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import {
  deleteLocalProof,
  listAllLocalProofUris,
  saveLocalProof,
} from "../services/localProofStorage";
import {
  cancelItemNotification,
  dismissOngoingFocusTimerNotification,
  showOngoingFocusTimerNotification,
  syncSummaryReminders,
  syncItemNotification,
} from "../services/notificationService";
import {
  type ActiveFocusTimer,
  getAcknowledgedMissedTaskIds,
  getActiveFocusTimer,
  getTutorialCompleted,
  hasAnyVisionKey,
  saveAcknowledgedMissedTaskIds,
  saveActiveFocusTimer,
  setTutorialCompleted,
} from "../services/secureStorage";
import { syncCloudNow, triggerBackgroundCloudSync } from "../services/syncService";
import { COLORS } from "../theme/colors";
import type {
  AnalyticsResponse,
  CaptureMode,
  ExtractedItemPreview,
  ItemCreateRequest,
  ItemResponse,
  ProviderFailureDetail,
} from "../types/api";
import { formatLocalIsoWithOffset } from "../utils/dateUtils";
import {
  advanceDateByRecurrence,
  buildMarkedDates,
  buildTaskDaySummaries,
  CANCELED_DOT_COLOR,
  EVENT_DOT_COLOR,
  filterItemsByDateKey,
  KILL_SWITCH_DOT_COLOR,
  OVERDUE_DOT_COLOR,
  TASK_ACTIVE_COLOR,
  TASK_DONE_COLOR,
  TASK_INCOMPLETE_COLOR,
  toLocalDateKey,
} from "../utils/calendarUtils";

type Props = NativeStackScreenProps<RootStackParamList, "Home">;
type CalendarTab = "events" | "tasks";

interface PendingExtractionError {
  asset: ScreenshotAssetInput;
  captureMode: CaptureMode;
  message: string;
  code: string;
  providerErrors: ProviderFailureDetail[];
  retryAt: string | null;
}

interface ActiveDialogState {
  title: string;
  message: string;
  tone: ConfirmModalTone;
  confirmLabel: string;
  cancelLabel: string | null;
  onConfirm: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  analytics: "Progress",
  event: "Events",
  task: "Tasks",
  kill_switch: "Kill Switches",
  calendar: "Calendar",
};

export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const [items, setItems] = useState<ItemResponse[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("analytics");
  const [calendarTab, setCalendarTab] = useState<CalendarTab>("events");
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toLocalDateKey(new Date()));
  const [visibleMonth, setVisibleMonth] = useState<{ year: number; monthIndex: number }>(() => {
    const today = new Date();
    return { year: today.getFullYear(), monthIndex: today.getMonth() };
  });

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [addSheetOpen, setAddSheetOpen] = useState<boolean>(false);
  const [addCaptureMode, setAddCaptureMode] = useState<CaptureMode>("event_or_kill_switch");
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(false);
  const [spotlightRect, setSpotlightRect] = useState<SpotlightRect | null>(null);
  const [batchReview, setBatchReview] = useState<{
    asset: ScreenshotAssetInput;
    items: ExtractedItemPreview[];
    providerUsed: string;
    timezone: string;
  } | null>(null);
  const [savingBatch, setSavingBatch] = useState<boolean>(false);
  const [selectionMode, setSelectionMode] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState<boolean>(false);
  const [showAttendedEvents, setShowAttendedEvents] = useState<boolean>(false);
  const [showPaidKillSwitches, setShowPaidKillSwitches] = useState<boolean>(false);
  const [acknowledgedMissedIds, setAcknowledgedMissedIds] = useState<Set<string>>(() => new Set());
  const [timerTask, setTimerTask] = useState<ItemResponse | null>(null);
  const [activeTimer, setActiveTimer] = useState<ActiveFocusTimer | null>(null);
  const [activeTimerTick, setActiveTimerTick] = useState<number>(0);
  const [dialog, setDialog] = useState<ActiveDialogState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const keyBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const searchBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const addBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const dockRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const calendarCardRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [extracting, setExtracting] = useState<boolean>(false);
  const [hasKeys, setHasKeys] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [extractionError, setExtractionError] = useState<PendingExtractionError | null>(null);
  const [imageSources, setImageSources] = useState<Record<string, ProofImageSource>>({});
  const [zoomTarget, setZoomTarget] = useState<{
    title: string;
    source: ProofImageSource;
  } | null>(null);

  const loadFeed = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    setLoadError(null);

    try {
      if (isRefresh) {
        await syncCloudNow().catch(() => undefined);
      }
      const todayYmd = toLocalDateKey(new Date());
      const [listResult, analyticsResult, keysConfigured, tutorialDone, ackIds, savedTimer] =
        await Promise.all([
          listItems(),
          getAnalytics().catch(() => null),
          hasAnyVisionKey(),
          getTutorialCompleted(),
          getAcknowledgedMissedTaskIds(todayYmd),
          getActiveFocusTimer(),
        ]);
      hasLoadedOnceRef.current = true;
      let loadedItems = listResult.items;

      if (savedTimer) {
        const matchedTask = loadedItems.find((entry) => entry.id === savedTimer.taskId);
        if (!matchedTask || matchedTask.is_completed) {
          void saveActiveFocusTimer(null);
          void dismissOngoingFocusTimerNotification();
          setActiveTimer(null);
        } else if (
          savedTimer.running &&
          savedTimer.endsAtMs !== null &&
          savedTimer.endsAtMs <= Date.now()
        ) {
          // Timer finished while app was backgrounded or killed by low RAM.
          void saveActiveFocusTimer(null);
          void dismissOngoingFocusTimerNotification();
          setActiveTimer(null);
          const completed = await updateItem(matchedTask.id, { is_completed: true });
          loadedItems = loadedItems.map((entry) =>
            entry.id === completed.id ? completed : entry,
          );
          const refreshedStats = await getAnalytics().catch(() => null);
          if (refreshedStats) {
            setAnalytics(refreshedStats);
          }
          setToast({
            message: `Timer finished! "${matchedTask.title}" marked Done.`,
            icon: "checkmark-circle",
          });
        } else {
          setActiveTimer(savedTimer);
          if (savedTimer.running && savedTimer.endsAtMs !== null) {
            void showOngoingFocusTimerNotification(
              savedTimer.taskId,
              savedTimer.taskTitle,
              new Date(savedTimer.endsAtMs),
            );
          }
        }
      } else {
        setActiveTimer(null);
      }

      setItems(loadedItems);
      setAcknowledgedMissedIds(new Set(ackIds));
      void syncSummaryReminders(loadedItems);
      if (analyticsResult && !(savedTimer?.running && savedTimer.endsAtMs && savedTimer.endsAtMs <= Date.now())) {
        setAnalytics(analyticsResult);
      }
      setHasKeys(keysConfigured);
      if (!tutorialDone) {
        setTutorialOpen(true);
      }

      const proofUris = listAllLocalProofUris();
      const localMap: Record<string, ProofImageSource> = {};
      for (const item of listResult.items) {
        const uri = proofUris[item.id];
        if (uri) {
          localMap[item.id] = { uri };
        }
      }
      setImageSources((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(localMap);
        if (prevKeys.length !== nextKeys.length) {
          return localMap;
        }
        for (const key of nextKeys) {
          const prevEntry = prev[key];
          const nextEntry = localMap[key];
          if (!prevEntry || !("uri" in prevEntry) || !("uri" in nextEntry) || prevEntry.uri !== nextEntry.uri) {
            return localMap;
          }
        }
        return prev;
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not load items from the server.";
      setLoadError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadFeed(false);
    }, [loadFeed]),
  );

  useEffect(() => {
    triggerBackgroundCloudSync(() => {
      void loadFeed(false);
    });
    let prevState = AppState.currentState;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (prevState !== "active" && nextState === "active") {
        triggerBackgroundCloudSync(() => {
          void loadFeed(false);
        });
      }
      prevState = nextState;
    });
    return () => sub.remove();
  }, [loadFeed]);

  useEffect(() => {
    if (!activeTimer?.running || timerTask !== null) {
      return;
    }
    const interval = setInterval(() => {
      if (activeTimer.endsAtMs !== null && activeTimer.endsAtMs <= Date.now()) {
        void loadFeed(false);
      } else {
        setActiveTimerTick((n) => n + 1);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [activeTimer, loadFeed, timerTask]);

  const runExtraction = useCallback(
    async (asset: ScreenshotAssetInput, captureMode: CaptureMode) => {
      setExtracting(true);
      setExtractionError(null);
      try {
        const preview = await extractScreenshotPreview(asset, captureMode);
        if (preview.items.length === 1) {
          const single = preview.items[0];
          const isKill = single.item_type === "kill_switch";
          const fallbackIso = new Date().toISOString();
          const created = await createItem(
            {
              item_type: single.item_type,
              title: single.title,
              timezone: preview.timezone,
              is_all_day: single.is_all_day,
              event_start: isKill ? null : single.event_start ?? fallbackIso,
              event_end: isKill ? null : single.event_end,
              venue: single.item_type === "event" ? single.venue : null,
              notes: single.notes,
              charge_date: isKill ? single.charge_date ?? fallbackIso : null,
              cancel_url: isKill ? single.cancel_url : null,
              repeat_frequency: single.repeat_frequency,
              repeat_interval: single.repeat_interval,
              repeat_until: single.repeat_until,
            },
            preview.provider_used,
          );
          saveLocalProof(created.id, asset.uri, asset.mimeType);
          await syncItemNotification(created);
          navigation.navigate("ItemDetail", {
            itemId: created.id,
            initialItem: created,
          });
        } else {
          setBatchReview({
            asset,
            items: preview.items,
            providerUsed: preview.provider_used,
            timezone: preview.timezone,
          });
        }
      } catch (err) {
        if (err instanceof DropDateApiError) {
          setExtractionError({
            asset,
            captureMode,
            message: err.detail,
            code: err.code,
            providerErrors: err.providerErrors,
            retryAt: err.retryAt,
          });
        } else {
          setExtractionError({
            asset,
            captureMode,
            message: err instanceof Error ? err.message : "Unexpected error during extraction.",
            code: "UNKNOWN_ERROR",
            providerErrors: [],
            retryAt: null,
          });
        }
      } finally {
        setExtracting(false);
      }
    },
    [navigation],
  );

  const handleSaveBatch = useCallback(
    async (payloads: ItemCreateRequest[]) => {
      if (!batchReview) {
        return;
      }
      setSavingBatch(true);
      try {
        const saved = await createItemsBatch(
          { items: payloads },
          batchReview.providerUsed,
        );
        for (const item of saved.items) {
          saveLocalProof(item.id, batchReview.asset.uri, batchReview.asset.mimeType);
          await syncItemNotification(item);
        }
        setBatchReview(null);
        await loadFeed(true);
        setToast({
          message: `Saved ${saved.items.length} ${saved.items.length === 1 ? "item" : "items"}`,
          icon: "checkmark-circle",
        });
        const firstType = saved.items[0]?.item_type;
        if (firstType === "task") {
          setActiveTab("task");
        } else if (firstType === "kill_switch") {
          setActiveTab("kill_switch");
        } else if (firstType === "event") {
          setActiveTab("event");
        }
      } catch (err) {
        setDialog({
          title: "Save Failed",
          message: err instanceof Error ? err.message : "Could not save extracted items.",
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
      } finally {
        setSavingBatch(false);
      }
    },
    [batchReview, loadFeed],
  );

  const handleCameraAction = useCallback(async () => {
    const mode = addCaptureMode;
    setAddSheetOpen(false);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setDialog({
        title: "Camera Permission Required",
        message:
          "Please grant camera access so Before48 can photograph schedules, flyers, or tasks.",
        tone: "info",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.65,
    });
    if (result.canceled || result.assets.length === 0) {
      return;
    }
    const captured = result.assets[0];
    await runExtraction(
      {
        uri: captured.uri,
        fileName: captured.fileName ?? "camera-capture.jpg",
        mimeType: captured.mimeType ?? "image/jpeg",
      },
      mode,
    );
  }, [addCaptureMode, runExtraction]);

  const handleGalleryAction = useCallback(async () => {
    const mode = addCaptureMode;
    setAddSheetOpen(false);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setDialog({
        title: "Photos Permission Required",
        message: "Please grant photo library access so Before48 can read your screenshot.",
        tone: "info",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.65,
    });
    if (result.canceled || result.assets.length === 0) {
      return;
    }
    const picked = result.assets[0];
    await runExtraction(
      {
        uri: picked.uri,
        fileName: picked.fileName ?? "screenshot.jpg",
        mimeType: picked.mimeType ?? "image/jpeg",
      },
      mode,
    );
  }, [addCaptureMode, runExtraction]);

  const handleManualAction = useCallback(() => {
    const mode = addCaptureMode;
    setAddSheetOpen(false);
    navigation.navigate("ItemDetail", {
      initialDateKey: activeTab === "calendar" ? selectedDateKey : undefined,
      initialItemType:
        mode === "task"
          ? "task"
          : activeTab === "kill_switch"
            ? "kill_switch"
            : "event",
    });
  }, [activeTab, addCaptureMode, navigation, selectedDateKey]);

  const handleExportIcs = useCallback(async (item: ItemResponse) => {
    try {
      await exportItemIcs(item.id);
      setToast({ message: `Exported "${item.title}" (.ics)`, icon: "share-outline" });
    } catch (err) {
      setDialog({
        title: "Calendar Export Failed",
        message: err instanceof Error ? err.message : "Could not export .ics file.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const handleOpenCancelUrl = useCallback(async (item: ItemResponse) => {
    if (!item.cancel_url) {
      return;
    }
    try {
      await Linking.openURL(item.cancel_url);
    } catch {
      setDialog({
        title: "Could Not Open URL",
        message: `Unable to open ${item.cancel_url}`,
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const handleMarkKillSwitchPaid = useCallback(async (item: ItemResponse) => {
    const isRecurring = item.repeat_frequency !== "none";
    if (isRecurring && item.charge_date) {
      const prevChargeDate = item.charge_date;
      const base = new Date(item.charge_date);
      if (Number.isNaN(base.getTime())) {
        return;
      }
      const nextCharge = advanceDateByRecurrence(
        base,
        item.repeat_frequency,
        item.repeat_interval,
        1,
      );
      const nextChargeIso = formatLocalIsoWithOffset(nextCharge);
      try {
        const updated = await updateItem(item.id, {
          charge_date: nextChargeIso,
          is_completed: false,
        });
        await syncItemNotification(updated);
        setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
        const nextLabel = nextCharge.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        });
        setToast({
          message: `Paid "${item.title}" · Next due ${nextLabel}`,
          icon: "checkmark-circle",
          actionLabel: "Undo",
          onAction: () => {
            void updateItem(item.id, { charge_date: prevChargeDate })
              .then((reverted) => {
                setItems((prev) => prev.map((e) => (e.id === reverted.id ? reverted : e)));
                void syncItemNotification(reverted);
              })
              .catch(() => undefined);
          },
        });
      } catch (err) {
        setDialog({
          title: "Update Failed",
          message: err instanceof Error ? err.message : "Could not advance billing cycle.",
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
      }
      return;
    }

    const nextPaid = !item.is_completed;
    setItems((prev) =>
      prev.map((entry) =>
        entry.id === item.id ? { ...entry, is_completed: nextPaid } : entry,
      ),
    );
    try {
      const updated = await updateItem(item.id, { is_completed: nextPaid });
      await syncItemNotification(updated);
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      setToast({
        message: nextPaid
          ? `Marked "${item.title}" as Paid`
          : `Moved "${item.title}" back to active`,
        icon: nextPaid ? "checkmark-circle" : "arrow-undo",
        actionLabel: "Undo",
        onAction: () => void handleMarkKillSwitchPaid(updated),
      });
    } catch (err) {
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
      setDialog({
        title: "Update Failed",
        message: err instanceof Error ? err.message : "Could not update payment status.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const handleToggleCanceled = useCallback(async (item: ItemResponse, nextCanceled: boolean) => {
    setItems((prev) =>
      prev.map((entry) =>
        entry.id === item.id ? { ...entry, is_canceled: nextCanceled } : entry,
      ),
    );
    try {
      const updated = await updateItem(item.id, { is_canceled: nextCanceled });
      await syncItemNotification(updated);
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      setToast({
        message: nextCanceled ? `"${item.title}" marked canceled` : `"${item.title}" reactivated`,
        icon: nextCanceled ? "checkmark-circle" : "flash",
        actionLabel: "Undo",
        onAction: () => void handleToggleCanceled(updated, !nextCanceled),
      });
      void getAnalytics()
        .then((refreshed) => setAnalytics(refreshed))
        .catch(() => undefined);
    } catch (err) {
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
      setDialog({
        title: "Update Failed",
        message: err instanceof Error ? err.message : "Could not update item status.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const handleAcknowledgeMissed = useCallback((item: ItemResponse) => {
    const todayYmd = toLocalDateKey(new Date());
    setAcknowledgedMissedIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      void saveAcknowledgedMissedTaskIds(todayYmd, Array.from(next));
      return next;
    });
    setToast({
      message: `Confirmed "${item.title}" — moved to active`,
      icon: "arrow-down-circle",
      actionLabel: "Undo",
      onAction: () => {
        setAcknowledgedMissedIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          void saveAcknowledgedMissedTaskIds(todayYmd, Array.from(next));
          return next;
        });
      },
    });
  }, []);

  const handleMoveToToday = useCallback(async (item: ItemResponse) => {
    const now = new Date();
    const moveDate = (iso: string | null, allDay: boolean): string => {
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
      if (iso && !allDay) {
        const parsed = new Date(iso);
        if (!Number.isNaN(parsed.getTime())) {
          next.setHours(parsed.getHours(), parsed.getMinutes(), 0, 0);
        }
      }
      return formatLocalIsoWithOffset(next);
    };

    const prevStart = item.event_start;
    const prevEnd = item.event_end;
    const prevDeadline = item.deadline_at;

    const newStart = moveDate(item.event_start, item.is_all_day);
    let newEnd: string | null = item.event_end;
    if (item.event_start && item.event_end) {
      const startMs = Date.parse(item.event_start);
      const endMs = Date.parse(item.event_end);
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
        const durationMs = endMs - startMs;
        newEnd = formatLocalIsoWithOffset(new Date(Date.parse(newStart) + durationMs));
      }
    }
    const newDeadline =
      item.deadline_at && Date.parse(item.deadline_at) < now.getTime()
        ? formatLocalIsoWithOffset(
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0),
          )
        : item.deadline_at;

    try {
      const updated = await updateItem(item.id, {
        event_start: newStart,
        event_end: newEnd,
        deadline_at: newDeadline,
      });
      await syncItemNotification(updated);
      setItems((prev) => {
        const next = prev.map((entry) => (entry.id === updated.id ? updated : entry));
        void syncSummaryReminders(next);
        return next;
      });
      void getAnalytics()
        .then((refreshed) => setAnalytics(refreshed))
        .catch(() => undefined);
      setToast({
        message: `Moved "${item.title}" to Today`,
        icon: "today-outline",
        actionLabel: "Undo",
        onAction: () => {
          void updateItem(item.id, {
            event_start: prevStart,
            event_end: prevEnd,
            deadline_at: prevDeadline,
          })
            .then((reverted) => {
              setItems((prev) => prev.map((e) => (e.id === reverted.id ? reverted : e)));
              void syncItemNotification(reverted);
              void getAnalytics()
                .then((r) => setAnalytics(r))
                .catch(() => undefined);
            })
            .catch(() => undefined);
        },
      });
    } catch (err) {
      setDialog({
        title: "Update Failed",
        message: err instanceof Error ? err.message : "Could not reschedule task.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const handleToggleCompleted = useCallback(async (item: ItemResponse, nextCompleted: boolean) => {
    setItems((prev) => {
      const next = prev.map((entry) =>
        entry.id === item.id ? { ...entry, is_completed: nextCompleted } : entry,
      );
      void syncSummaryReminders(next);
      return next;
    });
    try {
      const updated = await updateItem(item.id, { is_completed: nextCompleted });
      if (item.item_type === "event") {
        await syncItemNotification(updated);
      }
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      const isEv = item.item_type === "event";
      setToast({
        message: nextCompleted
          ? isEv
            ? `Marked "${item.title}" as Attended`
            : `Completed "${item.title}"`
          : isEv
            ? `Moved "${item.title}" back to upcoming`
            : `Moved "${item.title}" back to active`,
        icon: nextCompleted ? "checkmark-circle" : "arrow-undo",
        actionLabel: "Undo",
        onAction: () => void handleToggleCompleted(updated, !nextCompleted),
      });
      void getAnalytics()
        .then((refreshed) => setAnalytics(refreshed))
        .catch(() => undefined);
    } catch (err) {
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
      setDialog({
        title: "Update Failed",
        message: err instanceof Error ? err.message : "Could not update task status.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  }, []);

  const eventItems = useMemo(
    () => items.filter((item) => item.item_type === "event"),
    [items],
  );
  const activeEventItems = useMemo(
    () => eventItems.filter((item) => !item.is_completed),
    [eventItems],
  );
  const attendedEventItems = useMemo(
    () => eventItems.filter((item) => item.is_completed),
    [eventItems],
  );
  const eventAndBillItems = useMemo(
    () => items.filter((item) => item.item_type !== "task"),
    [items],
  );
  const taskItems = useMemo(
    () => items.filter((item) => item.item_type === "task"),
    [items],
  );
  const killSwitchItems = useMemo(
    () => items.filter((item) => item.item_type === "kill_switch"),
    [items],
  );
  const activeKillSwitchItems = useMemo(
    () => killSwitchItems.filter((item) => !item.is_completed),
    [killSwitchItems],
  );
  const paidKillSwitchItems = useMemo(
    () => killSwitchItems.filter((item) => item.is_completed),
    [killSwitchItems],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return items;
    }
    return items.filter((item) => {
      const haystack = `${item.title} ${item.venue ?? ""} ${item.notes ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, searchQuery]);

  const eventMarkedDates = useMemo(
    () =>
      buildMarkedDates(
        eventAndBillItems,
        selectedDateKey,
        visibleMonth.year,
        visibleMonth.monthIndex,
      ),
    [eventAndBillItems, selectedDateKey, visibleMonth],
  );

  const taskDaySummaries = useMemo(
    () => buildTaskDaySummaries(taskItems, visibleMonth.year, visibleMonth.monthIndex),
    [taskItems, visibleMonth],
  );

  const calendarDayItems = useMemo(() => {
    const source = calendarTab === "tasks" ? taskItems : eventAndBillItems;
    return filterItemsByDateKey(source, selectedDateKey);
  }, [calendarTab, eventAndBillItems, selectedDateKey, taskItems]);

  const listData = useMemo(() => {
    if (searchOpen) {
      return searchResults;
    }
    if (activeTab === "event") {
      return activeEventItems;
    }
    if (activeTab === "kill_switch") {
      return activeKillSwitchItems;
    }
    if (activeTab === "calendar") {
      return calendarDayItems;
    }
    return taskItems;
  }, [
    activeEventItems,
    activeKillSwitchItems,
    activeTab,
    calendarDayItems,
    searchOpen,
    searchResults,
    taskItems,
  ]);

  const handleCompleteTutorial = useCallback(() => {
    setTutorialOpen(false);
    setSpotlightRect(null);
    void setTutorialCompleted(true);
  }, []);

  const handleTutorialStepChange = useCallback((tab: ActiveTab, spotlight: SpotlightKey) => {
    setSearchOpen(false);
    setSearchQuery("");
    setActiveTab(tab);

    if (spotlight === "none") {
      setSpotlightRect(null);
      return;
    }

    const measureTarget = () => {
      const targetMap: Record<
        Exclude<SpotlightKey, "none">,
        { ref: React.RefObject<React.ComponentRef<typeof View> | null>; radius: number }
      > = {
        keyBtn: { ref: keyBtnRef, radius: 21 },
        searchBtn: { ref: searchBtnRef, radius: 21 },
        addBtn: { ref: addBtnRef, radius: 21 },
        dock: { ref: dockRef, radius: 30 },
        calendarCard: { ref: calendarCardRef, radius: 22 },
      };
      const entry = targetMap[spotlight];
      entry.ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
        if (width > 0 && height > 0) {
          setSpotlightRect({ x, y, width, height, borderRadius: entry.radius });
        } else {
          setSpotlightRect(null);
        }
      });
    };

    // Wait a tick for tab transition layout (e.g., Calendar mount) before measuring.
    setTimeout(measureTarget, 120);
  }, []);

  const selectableItems = useMemo(() => {
    if (activeTab === "event") {
      return activeEventItems;
    }
    if (activeTab === "task") {
      return taskItems;
    }
    if (activeTab === "kill_switch") {
      return killSwitchItems;
    }
    return [];
  }, [activeTab, eventItems, killSwitchItems, taskItems]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const toggleSelectItem = useCallback((itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

  const enterSelectionWithItem = useCallback((item: ItemResponse) => {
    setSelectionMode(true);
    setSelectedIds(new Set([item.id]));
  }, []);

  const toggleSelectAll = useCallback(() => {
    const allSelected =
      selectableItems.length > 0 &&
      selectableItems.every((item) => selectedIds.has(item.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableItems.map((item) => item.id)));
    }
  }, [selectableItems, selectedIds]);

  const executeBulkDelete = useCallback(
    async (idsToDelete: string[], label: string, options?: { allowUndo?: boolean }) => {
      const allowUndo = options?.allowUndo ?? false;
      setBulkBusy(true);
      try {
        await bulkDeleteItems(idsToDelete);
        for (const id of idsToDelete) {
          if (!allowUndo) {
            deleteLocalProof(id);
          }
          await cancelItemNotification(id);
        }
        setDialog(null);
        exitSelectionMode();
        await loadFeed(true);
        setToast({
          message: `Deleted ${idsToDelete.length} ${label}`,
          icon: "trash-outline",
          actionLabel: allowUndo ? "Undo" : undefined,
          onAction: allowUndo
            ? () => {
                void restoreItemsBulk(idsToDelete)
                  .then(() => loadFeed(true))
                  .then(() => {
                    setToast({
                      message: `Restored ${idsToDelete.length} ${label}`,
                      icon: "arrow-undo",
                    });
                  })
                  .catch((err) => {
                    setDialog({
                      title: "Restore Failed",
                      message:
                        err instanceof Error
                          ? err.message
                          : "Could not restore cleared tasks.",
                      tone: "warning",
                      confirmLabel: "OK",
                      cancelLabel: null,
                      onConfirm: () => setDialog(null),
                    });
                  });
              }
            : undefined,
        });
      } catch (err) {
        setDialog({
          title: "Delete Failed",
          message: err instanceof Error ? err.message : "Could not delete selected items.",
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
      } finally {
        setBulkBusy(false);
      }
    },
    [exitSelectionMode, loadFeed],
  );

  const confirmBulkDeleteSelected = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      return;
    }
    const noun = ids.length === 1 ? "item" : "items";
    setDialog({
      title: `Delete ${ids.length} ${noun}?`,
      message: "This permanently removes the selected items and their local screenshots.",
      tone: "destructive",
      confirmLabel: `Delete (${ids.length})`,
      cancelLabel: "Cancel",
      onConfirm: () => void executeBulkDelete(ids, noun),
    });
  }, [executeBulkDelete, selectedIds]);

  const confirmClearDoneTasks = useCallback(
    (doneItems: ItemResponse[]) => {
      if (doneItems.length === 0) {
        return;
      }
      const ids = doneItems.map((t) => t.id);
      const noun = ids.length === 1 ? "completed task" : "completed tasks";
      setDialog({
        title: `Clear ${ids.length} ${noun}?`,
        message:
          "Completed tasks will be removed from One-Time Done. You can tap Undo right after or restore them from Settings → Recently Deleted.",
        tone: "destructive",
        confirmLabel: "Clear Done",
        cancelLabel: "Cancel",
        onConfirm: () => void executeBulkDelete(ids, noun, { allowUndo: true }),
      });
    },
    [executeBulkDelete],
  );

  const handleBulkMarkDone = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      return;
    }
    setBulkBusy(true);
    try {
      for (const id of ids) {
        await updateItem(id, { is_completed: true });
      }
      exitSelectionMode();
      await loadFeed(true);
      setToast({
        message: `Marked ${ids.length} ${ids.length === 1 ? "task" : "tasks"} Done`,
        icon: "checkmark-circle",
      });
    } catch (err) {
      setDialog({
        title: "Update Failed",
        message: err instanceof Error ? err.message : "Could not update selected tasks.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setBulkBusy(false);
    }
  }, [exitSelectionMode, loadFeed, selectedIds]);

  const handleSelectTab = useCallback((tab: ActiveTab) => {
    setSearchOpen(false);
    setSearchQuery("");
    setSelectionMode(false);
    setSelectedIds(new Set());
    setActiveTab(tab);
  }, []);

  const openAddSheet = () => {
    setAddCaptureMode(activeTab === "task" || (activeTab === "calendar" && calendarTab === "tasks")
      ? "task"
      : "event_or_kill_switch");
    setAddSheetOpen(true);
  };

  const handleTimelinePressItem = useCallback(
    (item: ItemResponse) => {
      if (selectionMode) {
        toggleSelectItem(item.id);
      } else {
        navigation.navigate("ItemDetail", { itemId: item.id, initialItem: item });
      }
    },
    [navigation, selectionMode, toggleSelectItem],
  );

  const handleTimelinePressThumb = useCallback((item: ItemResponse, source: ProofImageSource) => {
    setZoomTarget({ title: item.title, source });
  }, []);

  const handleTimelineToggleCompleted = useCallback(
    (item: ItemResponse, nextVal: boolean) => {
      void handleToggleCompleted(item, nextVal);
    },
    [handleToggleCompleted],
  );

  const handleTimelineMoveToToday = useCallback(
    (item: ItemResponse) => {
      void handleMoveToToday(item);
    },
    [handleMoveToToday],
  );

  const handleTimelineStartTimer = useCallback((task: ItemResponse) => {
    setTimerTask(task);
  }, []);

  const handleTimelineClearDone = useCallback(
    (doneItems: ItemResponse[]) => {
      confirmClearDoneTasks(doneItems);
    },
    [confirmClearDoneTasks],
  );

  const renderCard = useCallback(
    ({ item }: { item: ItemResponse }) => {
      const source = imageSources[item.id] ?? null;
      const inSelection = selectionMode && !searchOpen && activeTab !== "calendar";
      return (
        <ItemCard
          item={item}
          imageSource={source}
          showCategoryLabel={searchOpen}
          compact={searchOpen}
          selectionMode={inSelection}
          selected={selectedIds.has(item.id)}
          onPressCard={() => {
            if (inSelection) {
              toggleSelectItem(item.id);
            } else {
              navigation.navigate("ItemDetail", { itemId: item.id, initialItem: item });
            }
          }}
          onLongPress={
            !searchOpen && activeTab !== "calendar"
              ? () => enterSelectionWithItem(item)
              : undefined
          }
          onPressThumb={() => {
            if (source) {
              setZoomTarget({ title: item.title, source });
            }
          }}
          onStartTimer={
            item.item_type === "task" && item.time_limit_minutes
              ? () => setTimerTask(item)
              : undefined
          }
          onExportIcs={() => void handleExportIcs(item)}
          onOpenCancelUrl={() => void handleOpenCancelUrl(item)}
          onToggleCanceled={(nextVal) => void handleToggleCanceled(item, nextVal)}
          onToggleCompleted={(nextVal) => void handleToggleCompleted(item, nextVal)}
          onMarkPaid={
            item.item_type === "kill_switch"
              ? () => void handleMarkKillSwitchPaid(item)
              : undefined
          }
        />
      );
    },
    [
      activeTab,
      enterSelectionWithItem,
      handleExportIcs,
      handleMarkKillSwitchPaid,
      handleOpenCancelUrl,
      handleToggleCanceled,
      handleToggleCompleted,
      imageSources,
      navigation,
      searchOpen,
      selectedIds,
      selectionMode,
      toggleSelectItem,
    ],
  );

  const calendarHeader =
    !searchOpen && activeTab === "calendar" ? (
      <View ref={calendarCardRef} collapsable={false} style={styles.calendarCard}>
        <View style={styles.calendarTabRow}>
          <Pressable
            style={[
              styles.calendarTabPill,
              calendarTab === "events" && styles.calendarTabPillActive,
            ]}
            onPress={() => setCalendarTab("events")}
          >
            <Text
              style={[
                styles.calendarTabText,
                calendarTab === "events" && styles.calendarTabTextActive,
              ]}
            >
              Events
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.calendarTabPill,
              calendarTab === "tasks" && styles.calendarTabTaskActive,
            ]}
            onPress={() => setCalendarTab("tasks")}
          >
            <Text
              style={[
                styles.calendarTabText,
                calendarTab === "tasks" && styles.calendarTabTextActive,
              ]}
            >
              Tasks
            </Text>
          </Pressable>
        </View>

        {calendarTab === "events" ? (
          <>
            <Calendar
              markingType="multi-dot"
              markedDates={eventMarkedDates}
              onDayPress={(day: DateData) => setSelectedDateKey(day.dateString)}
              onMonthChange={(month: DateData) =>
                setVisibleMonth({ year: month.year, monthIndex: month.month - 1 })
              }
              theme={{
                calendarBackground: COLORS.surface,
                dayTextColor: COLORS.textPrimary,
                textDisabledColor: "#5C4B3B",
                textSectionTitleColor: COLORS.accent,
                todayTextColor: COLORS.accent,
                selectedDayBackgroundColor: COLORS.primary,
                selectedDayTextColor: COLORS.white,
                arrowColor: COLORS.accent,
                monthTextColor: COLORS.textPrimary,
                textMonthFontWeight: "700",
              }}
            />
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: EVENT_DOT_COLOR }]} />
                <Text style={styles.legendLabel}>Event</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: TASK_DONE_COLOR }]} />
                <Text style={styles.legendLabel}>Attended</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: KILL_SWITCH_DOT_COLOR }]} />
                <Text style={styles.legendLabel}>Kill Switch</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: OVERDUE_DOT_COLOR }]} />
                <Text style={styles.legendLabel}>Overdue</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: CANCELED_DOT_COLOR }]} />
                <Text style={styles.legendLabel}>Canceled</Text>
              </View>
            </View>
          </>
        ) : (
          <>
            <Calendar
              onDayPress={(day: DateData) => setSelectedDateKey(day.dateString)}
              onMonthChange={(month: DateData) =>
                setVisibleMonth({ year: month.year, monthIndex: month.month - 1 })
              }
              dayComponent={({ date, state }) => {
                if (!date) {
                  return <View style={styles.taskDayCell} />;
                }
                const summary = taskDaySummaries[date.dateString];
                const isSelected = date.dateString === selectedDateKey;
                const isDisabled = state === "disabled";
                return (
                  <Pressable
                    style={[
                      styles.taskDayCell,
                      isSelected && styles.taskDayCellSelected,
                    ]}
                    onPress={() => setSelectedDateKey(date.dateString)}
                  >
                    <Text
                      style={[
                        styles.taskDayNumber,
                        isDisabled && styles.taskDayDisabled,
                        isSelected && styles.taskDayNumberSelected,
                      ]}
                    >
                      {date.day}
                    </Text>
                    {summary ? (
                      <View style={[styles.taskCountBadge, { backgroundColor: summary.color }]}>
                        <Text style={styles.taskCountText}>{summary.label}</Text>
                      </View>
                    ) : (
                      <View style={styles.taskBadgeSpacer} />
                    )}
                  </Pressable>
                );
              }}
              theme={{
                calendarBackground: COLORS.surface,
                dayTextColor: COLORS.textPrimary,
                textDisabledColor: "#5C4B3B",
                textSectionTitleColor: COLORS.accent,
                todayTextColor: COLORS.accent,
                arrowColor: COLORS.accent,
                monthTextColor: COLORS.textPrimary,
                textMonthFontWeight: "700",
              }}
            />
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: TASK_ACTIVE_COLOR }]} />
                <Text style={styles.legendLabel}>Not Started</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: TASK_INCOMPLETE_COLOR }]} />
                <Text style={styles.legendLabel}>Incomplete</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: OVERDUE_DOT_COLOR }]} />
                <Text style={styles.legendLabel}>Overdue</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: TASK_DONE_COLOR }]} />
                <Text style={styles.legendLabel}>Done</Text>
              </View>
            </View>
          </>
        )}

        <View style={styles.dayHeaderRow}>
          <Text style={styles.selectedDayHeading}>
            {selectedDateKey === toLocalDateKey(new Date()) ? "Today" : selectedDateKey}
          </Text>
          <Text style={styles.dayCountText}>
            {calendarDayItems.length}{" "}
            {calendarTab === "tasks"
              ? calendarDayItems.length === 1
                ? "Task"
                : "Tasks"
              : calendarDayItems.length === 1
                ? "Event"
                : "Events"}
          </Text>
        </View>
      </View>
    ) : undefined;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom", "left", "right"]}>
      <View style={styles.header}>
        <Text
          style={styles.headerTitle}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {selectionMode
            ? `${selectedIds.size} Selected`
            : searchOpen
              ? "Search"
              : TAB_TITLES[activeTab]}
        </Text>
        {selectionMode ? (
          <Pressable style={styles.doneSelectBtn} onPress={exitSelectionMode}>
            <Text style={styles.doneSelectText}>Done</Text>
          </Pressable>
        ) : (
          <View style={styles.headerIcons}>
            <View ref={keyBtnRef} collapsable={false}>
              <Pressable
                style={styles.circleBtn}
                onPress={() => navigation.navigate("Settings")}
              >
                <View style={styles.keyIconWrap}>
                  <Ionicons name="key-outline" size={19} color={COLORS.textPrimary} />
                  {!hasKeys ? <View style={styles.keyAlertDot} /> : null}
                </View>
              </Pressable>
            </View>
            <View ref={searchBtnRef} collapsable={false}>
              <Pressable
                style={[styles.circleBtn, searchOpen && styles.circleBtnActive]}
                onPress={() => {
                  setSearchOpen((prev) => {
                    if (prev) {
                      setSearchQuery("");
                    }
                    return !prev;
                  });
                }}
              >
                <Ionicons
                  name={searchOpen ? "close" : "search-outline"}
                  size={20}
                  color={searchOpen ? COLORS.white : COLORS.textPrimary}
                />
              </Pressable>
            </View>
            <View ref={addBtnRef} collapsable={false}>
              <Pressable
                style={styles.circleBtn}
                onPress={openAddSheet}
                disabled={extracting}
              >
                <Ionicons name="add" size={24} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {searchOpen ? (
        <View style={styles.searchBarWrap}>
          <Ionicons name="search-outline" size={18} color={COLORS.accent} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search events, tasks, kill switches..."
            placeholderTextColor={COLORS.textMuted}
            autoFocus
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color={COLORS.accent} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.content}>
        {activeTimer && timerTask === null ? (() => {
          const secsLeft =
            activeTimer.running && activeTimer.endsAtMs !== null
              ? Math.max(0, Math.ceil((activeTimer.endsAtMs - Date.now()) / 1000))
              : activeTimer.remainingSecWhenPaused;
          const mins = Math.floor(secsLeft / 60);
          const secs = String(secsLeft % 60).padStart(2, "0");
          const _tick = activeTimerTick;
          void _tick;
          return (
            <Pressable
              style={styles.activeTimerBar}
              onPress={() => {
                const found = items.find((entry) => entry.id === activeTimer.taskId);
                if (found) {
                  setTimerTask(found);
                }
              }}
            >
              <View style={styles.activeTimerLeft}>
                <Ionicons name="timer" size={16} color={COLORS.accent} />
                <Text style={styles.activeTimerTitle} numberOfLines={1}>
                  {activeTimer.running ? "Focusing: " : "Paused: "}
                  {activeTimer.taskTitle}
                </Text>
              </View>
              <View style={styles.activeTimerClockPill}>
                <Text style={styles.activeTimerClockText}>
                  {mins}:{secs}
                </Text>
              </View>
            </Pressable>
          );
        })() : null}

        {extractionError ? (
          <ExtractionErrorBanner
            imageUri={extractionError.asset.uri}
            message={extractionError.message}
            code={extractionError.code}
            providerErrors={extractionError.providerErrors}
            retryAt={extractionError.retryAt}
            onRetry={() =>
              void runExtraction(extractionError.asset, extractionError.captureMode)
            }
            onOpenSettings={() => navigation.navigate("Settings")}
            onDismiss={() => setExtractionError(null)}
          />
        ) : null}

        {loadError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable style={styles.retryInlineBtn} onPress={() => void loadFeed(false)}>
              <Text style={styles.retryInlineText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.loadingLabel}>Loading Before48...</Text>
          </View>
        ) : !searchOpen && activeTab === "analytics" ? (
          <ScrollView
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} />
            }
          >
            {analytics ? (
              <AnalyticsView
                analytics={analytics}
                onPressItemId={(id) => navigation.navigate("ItemDetail", { itemId: id })}
              />
            ) : (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Analytics unavailable</Text>
                <Text style={styles.emptySub}>
                  Pull down to refresh your progress dashboard.
                </Text>
              </View>
            )}
          </ScrollView>
        ) : !searchOpen && activeTab === "task" ? (
          <ScrollView
            contentContainerStyle={
              taskItems.length === 0 ? styles.emptyContainer : styles.listContent
            }
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} />
            }
          >
            {taskItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No tasks yet</Text>
                <Text style={styles.emptySub}>
                  Tap + above to add a task or link one to an Event.
                </Text>
              </View>
            ) : (
              <TaskTimelineView
                tasks={taskItems}
                events={eventItems}
                imageSources={imageSources}
                missedTaskReasons={analytics?.missed_task_reasons}
                acknowledgedMissedIds={acknowledgedMissedIds}
                selectionMode={selectionMode}
                selectedIds={selectedIds}
                onPressItem={handleTimelinePressItem}
                onLongPressItem={enterSelectionWithItem}
                onPressThumb={handleTimelinePressThumb}
                onToggleCompleted={handleTimelineToggleCompleted}
                onAcknowledgeMissed={handleAcknowledgeMissed}
                onMoveToToday={handleTimelineMoveToToday}
                onStartTimer={handleTimelineStartTimer}
                onClearDone={handleTimelineClearDone}
              />
            )}
          </ScrollView>
        ) : (
          <FlatList
            data={listData}
            keyExtractor={(item) => item.id}
            initialNumToRender={10}
            maxToRenderPerBatch={8}
            windowSize={7}
            removeClippedSubviews
            ListHeaderComponent={calendarHeader}
            ListFooterComponent={
              !searchOpen && activeTab === "event" && attendedEventItems.length > 0 ? (
                <View style={styles.attendedSection}>
                  <Pressable
                    style={styles.attendedHeader}
                    onPress={() => setShowAttendedEvents((prev) => !prev)}
                  >
                    <View style={styles.attendedTitleRow}>
                      <Ionicons name="checkmark-circle" size={16} color={COLORS.doneGreen} />
                      <Text style={styles.attendedHeading}>
                        Past / Attended ({attendedEventItems.length})
                      </Text>
                    </View>
                    <Ionicons
                      name={showAttendedEvents ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  {showAttendedEvents
                    ? attendedEventItems.map((ev) => (
                        <React.Fragment key={ev.id}>{renderCard({ item: ev })}</React.Fragment>
                      ))
                    : null}
                </View>
              ) : !searchOpen &&
                activeTab === "kill_switch" &&
                paidKillSwitchItems.length > 0 ? (
                <View style={styles.attendedSection}>
                  <Pressable
                    style={styles.attendedHeader}
                    onPress={() => setShowPaidKillSwitches((prev) => !prev)}
                  >
                    <View style={styles.attendedTitleRow}>
                      <Ionicons name="checkmark-circle" size={16} color={COLORS.doneGreen} />
                      <Text style={styles.attendedHeading}>
                        Paid ({paidKillSwitchItems.length})
                      </Text>
                    </View>
                    <Ionicons
                      name={showPaidKillSwitches ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  {showPaidKillSwitches
                    ? paidKillSwitchItems.map((ks) => (
                        <React.Fragment key={ks.id}>{renderCard({ item: ks })}</React.Fragment>
                      ))
                    : null}
                </View>
              ) : undefined
            }
            contentContainerStyle={
              listData.length === 0 &&
              activeTab !== "calendar" &&
              !(activeTab === "event" && attendedEventItems.length > 0) &&
              !(activeTab === "kill_switch" && paidKillSwitchItems.length > 0)
                ? styles.emptyContainer
                : styles.listContent
            }
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} />
            }
            renderItem={renderCard}
            ListEmptyComponent={
              !searchOpen && activeTab === "event" && attendedEventItems.length > 0 ? (
                <View style={styles.noUpcomingBox}>
                  <Text style={styles.noUpcomingText}>No upcoming events</Text>
                </View>
              ) : !searchOpen &&
                activeTab === "kill_switch" &&
                paidKillSwitchItems.length > 0 ? (
                <View style={styles.noUpcomingBox}>
                  <Text style={styles.noUpcomingText}>All kill switches paid</Text>
                </View>
              ) : (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>
                    {searchOpen
                      ? "No matching items"
                      : activeTab === "calendar"
                        ? `No ${calendarTab === "tasks" ? "tasks" : "events"} on this day`
                        : `No ${TAB_TITLES[activeTab].toLowerCase()} yet`}
                  </Text>
                  <Text style={styles.emptySub}>
                    {searchOpen
                      ? "Try a different title, venue, or note keyword."
                      : "Tap + in the top right to capture with Camera, Upload, or Add Manually."}
                  </Text>
                </View>
              )
            }
          />
        )}
      </View>

      {selectionMode ? (
        <View style={styles.selectionBar}>
          <Pressable style={styles.selectionActionBtn} onPress={toggleSelectAll}>
            <Ionicons
              name={
                selectableItems.length > 0 &&
                selectableItems.every((it) => selectedIds.has(it.id))
                  ? "checkbox"
                  : "square-outline"
              }
              size={18}
              color={COLORS.accent}
            />
            <Text style={styles.selectionActionText}>
              {selectableItems.length > 0 &&
              selectableItems.every((it) => selectedIds.has(it.id))
                ? "Deselect All"
                : "Select All"}
            </Text>
          </Pressable>

          <View style={styles.selectionRightBtns}>
            {activeTab === "task" ? (
              <Pressable
                style={[
                  styles.selectionPrimaryBtn,
                  (selectedIds.size === 0 || bulkBusy) && styles.selectionDisabled,
                ]}
                onPress={() => void handleBulkMarkDone()}
                disabled={selectedIds.size === 0 || bulkBusy}
              >
                <Ionicons name="checkmark-done" size={16} color={COLORS.white} />
                <Text style={styles.selectionPrimaryText}>Done</Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                styles.selectionDeleteBtn,
                (selectedIds.size === 0 || bulkBusy) && styles.selectionDisabled,
              ]}
              onPress={confirmBulkDeleteSelected}
              disabled={selectedIds.size === 0 || bulkBusy}
            >
              <Ionicons name="trash-outline" size={16} color={COLORS.white} />
              <Text style={styles.selectionPrimaryText}>
                Delete ({selectedIds.size})
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View ref={dockRef} collapsable={false}>
          <BottomNavBar activeTab={activeTab} onSelectTab={handleSelectTab} />
        </View>
      )}

      <Modal
        visible={addSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddSheetOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setAddSheetOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={() => undefined}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Add to Before48</Text>

            <View style={styles.modeToggleRow}>
              <Pressable
                style={[
                  styles.modeToggleBtn,
                  addCaptureMode === "event_or_kill_switch" && styles.modeToggleActive,
                ]}
                onPress={() => setAddCaptureMode("event_or_kill_switch")}
              >
                <Text
                  style={[
                    styles.modeToggleText,
                    addCaptureMode === "event_or_kill_switch" && styles.modeToggleTextActive,
                  ]}
                >
                  Event / Bill
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modeToggleBtn,
                  addCaptureMode === "task" && styles.modeToggleTaskActive,
                ]}
                onPress={() => setAddCaptureMode("task")}
              >
                <Text
                  style={[
                    styles.modeToggleText,
                    addCaptureMode === "task" && styles.modeToggleTextActive,
                  ]}
                >
                  Task
                </Text>
              </Pressable>
            </View>

            <Pressable style={styles.sheetOption} onPress={() => void handleCameraAction()}>
              <View style={styles.sheetOptionIcon}>
                <Ionicons name="camera-outline" size={20} color={COLORS.accent} />
              </View>
              <View style={styles.sheetOptionTextCol}>
                <Text style={styles.sheetOptionTitle}>Camera</Text>
                <Text style={styles.sheetOptionSub}>
                  Photograph a schedule, flyer, or handwritten task
                </Text>
              </View>
            </Pressable>

            <Pressable style={styles.sheetOption} onPress={() => void handleGalleryAction()}>
              <View style={styles.sheetOptionIcon}>
                <Ionicons name="image-outline" size={20} color={COLORS.accent} />
              </View>
              <View style={styles.sheetOptionTextCol}>
                <Text style={styles.sheetOptionTitle}>Upload Screenshot</Text>
                <Text style={styles.sheetOptionSub}>
                  Extract from an image in your gallery
                </Text>
              </View>
            </Pressable>

            <Pressable style={styles.sheetOption} onPress={handleManualAction}>
              <View style={styles.sheetOptionIcon}>
                <Ionicons name="create-outline" size={20} color={COLORS.accent} />
              </View>
              <View style={styles.sheetOptionTextCol}>
                <Text style={styles.sheetOptionTitle}>Manual Entry</Text>
                <Text style={styles.sheetOptionSub}>
                  {hasKeys
                    ? "Type details, custom repeat, or link task to an event"
                    : "No AI key needed — full manual control over events & tasks"}
                </Text>
              </View>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <BatchReviewModal
        visible={batchReview !== null}
        items={batchReview?.items ?? []}
        providerUsed={batchReview?.providerUsed ?? ""}
        timezone={batchReview?.timezone ?? "UTC"}
        saving={savingBatch}
        onCancel={() => setBatchReview(null)}
        onSaveSelected={(payloads) => void handleSaveBatch(payloads)}
      />

      <TutorialOverlay
        visible={tutorialOpen}
        targetRect={spotlightRect}
        onStepChange={handleTutorialStepChange}
        onComplete={handleCompleteTutorial}
      />

      <FocusTimerModal
        visible={timerTask !== null}
        task={timerTask}
        onTimerStateChange={(nextTimer) => setActiveTimer(nextTimer)}
        onCompleteTask={(task, finishedEarly) => {
          setTimerTask(null);
          setActiveTimer(null);
          void handleToggleCompleted(task, true);
          setToast({
            message: finishedEarly
              ? `Finished "${task.title}" early — marked Done!`
              : `Time's up! "${task.title}" marked Done!`,
            icon: "checkmark-circle",
          });
        }}
        onClose={() => setTimerTask(null)}
      />

      <ConfirmModal
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message ?? ""}
        tone={dialog?.tone ?? "primary"}
        confirmLabel={dialog?.confirmLabel ?? "Confirm"}
        cancelLabel={dialog ? dialog.cancelLabel : "Cancel"}
        loading={bulkBusy}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={() => {
          if (!bulkBusy) {
            setDialog(null);
          }
        }}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {extracting ? (
        <View style={styles.extractOverlay}>
          <View style={styles.extractCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.extractTitle}>Analyzing Image...</Text>
            <Text style={styles.extractSub}>
              Extracting dates, tasks, venue, or cancellation link
            </Text>
          </View>
        </View>
      ) : null}

      <ProofZoomModal
        visible={zoomTarget !== null}
        source={zoomTarget?.source ?? null}
        title={zoomTarget?.title ?? "Screenshot Proof"}
        onClose={() => setZoomTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 30,
    fontWeight: "800",
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  headerIcons: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    gap: 10,
  },
  circleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  circleBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.accent,
  },
  keyIconWrap: {
    position: "relative",
  },
  keyAlertDot: {
    position: "absolute",
    top: -2,
    right: -3,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.killSwitchRed,
  },
  searchBarWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 15,
    padding: 0,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  activeTimerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  activeTimerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  activeTimerTitle: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  activeTimerClockPill: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  activeTimerClockText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  calendarCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  calendarTabRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 4,
    paddingTop: 2,
    paddingBottom: 8,
  },
  calendarTabPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceDeep,
    alignItems: "center",
  },
  calendarTabPillActive: {
    backgroundColor: COLORS.primary,
  },
  calendarTabTaskActive: {
    backgroundColor: "#7C3AED",
  },
  calendarTabText: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.accent,
  },
  calendarTabTextActive: {
    color: COLORS.white,
  },
  taskDayCell: {
    width: 38,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    paddingVertical: 2,
  },
  taskDayCellSelected: {
    backgroundColor: COLORS.primary,
  },
  taskDayNumber: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.textPrimary,
  },
  taskDayDisabled: {
    color: "#5C4B3B",
  },
  taskDayNumberSelected: {
    color: COLORS.white,
  },
  taskCountBadge: {
    marginTop: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
    minWidth: 18,
    alignItems: "center",
  },
  taskCountText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: "800",
  },
  taskBadgeSpacer: {
    height: 15,
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#3A2817",
    marginTop: 6,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    fontSize: 11,
    color: COLORS.accent,
    fontWeight: "600",
  },
  dayHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingTop: 6,
    paddingBottom: 2,
  },
  selectedDayHeading: {
    fontSize: 18,
    fontWeight: "800",
    color: COLORS.textPrimary,
  },
  dayCountText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.accent,
  },
  listContent: {
    paddingBottom: 16,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingBottom: 24,
  },
  emptyBox: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 14,
    color: COLORS.accent,
    textAlign: "center",
    lineHeight: 20,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  loadingLabel: {
    color: COLORS.accent,
    fontSize: 14,
  },
  errorBox: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: COLORS.errorText,
    fontSize: 13,
  },
  retryInlineBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retryInlineText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.78)",
    justifyContent: "flex-end",
  },
  sheetCard: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
    alignSelf: "center",
    marginBottom: 6,
    opacity: 0.6,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  modeToggleRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  modeToggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceDeep,
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeToggleActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.accent,
  },
  modeToggleTaskActive: {
    backgroundColor: "#7C3AED",
    borderColor: "#C4B5FD",
  },
  modeToggleText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  modeToggleTextActive: {
    color: COLORS.white,
  },
  sheetOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 13,
  },
  sheetOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetOptionTextCol: {
    flex: 1,
  },
  sheetOptionTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  sheetOptionSub: {
    color: COLORS.accent,
    fontSize: 12,
    marginTop: 2,
  },
  extractOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  extractCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
    gap: 10,
  },
  extractTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  extractSub: {
    fontSize: 13,
    color: COLORS.accent,
    textAlign: "center",
  },
  doneSelectBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
  },
  doneSelectText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
  selectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  selectionActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
  },
  selectionActionText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  selectionRightBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selectionPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  selectionDeleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#E11D48",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  selectionPrimaryText: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: "800",
  },
  selectionDisabled: {
    opacity: 0.45,
  },
  attendedSection: {
    marginTop: 10,
    gap: 8,
  },
  attendedHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  attendedTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  attendedHeading: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: "700",
  },
  noUpcomingBox: {
    alignItems: "center",
    paddingVertical: 20,
  },
  noUpcomingText: {
    color: COLORS.textMuted,
    fontSize: 13.5,
    fontWeight: "600",
  },
});
