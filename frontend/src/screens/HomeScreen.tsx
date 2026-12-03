import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
  createItem,
  createItemsBatch,
  DropDateApiError,
  extractScreenshotPreview,
  getAnalytics,
  listItems,
  type ScreenshotAssetInput,
  updateItem,
} from "../api/client";
import { AnalyticsView } from "../components/AnalyticsView";
import { BatchReviewModal } from "../components/BatchReviewModal";
import { type ActiveTab, BottomNavBar } from "../components/BottomNavBar";
import { ExtractionErrorBanner } from "../components/ExtractionErrorBanner";
import { ItemCard } from "../components/ItemCard";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import { TaskTimelineView } from "../components/TaskTimelineView";
import {
  type SpotlightKey,
  type SpotlightRect,
  TutorialOverlay,
} from "../components/TutorialOverlay";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import { getLocalProofUri, saveLocalProof } from "../services/localProofStorage";
import { syncItemNotification } from "../services/notificationService";
import {
  getTutorialCompleted,
  hasAnyVisionKey,
  setTutorialCompleted,
} from "../services/secureStorage";
import { COLORS } from "../theme/colors";
import type {
  AnalyticsResponse,
  CaptureMode,
  ExtractedItemPreview,
  ItemCreateRequest,
  ItemResponse,
  ProviderFailureDetail,
} from "../types/api";
import {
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
      const [listResult, analyticsResult, keysConfigured, tutorialDone] = await Promise.all([
        listItems(),
        getAnalytics().catch(() => null),
        hasAnyVisionKey(),
        getTutorialCompleted(),
      ]);
      hasLoadedOnceRef.current = true;
      setItems(listResult.items);
      if (analyticsResult) {
        setAnalytics(analyticsResult);
      }
      setHasKeys(keysConfigured);
      if (!tutorialDone) {
        setTutorialOpen(true);
      }

      const localMap: Record<string, ProofImageSource> = {};
      for (const item of listResult.items) {
        const uri = getLocalProofUri(item.id);
        if (uri) {
          localMap[item.id] = { uri };
        }
      }
      setImageSources(localMap);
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
        const firstType = saved.items[0]?.item_type;
        if (firstType === "task") {
          setActiveTab("task");
        } else if (firstType === "kill_switch") {
          setActiveTab("kill_switch");
        } else if (firstType === "event") {
          setActiveTab("event");
        }
      } catch (err) {
        Alert.alert(
          "Save Failed",
          err instanceof Error ? err.message : "Could not save extracted items.",
        );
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
      Alert.alert(
        "Permission Required",
        "Please grant camera access so Before48 can photograph schedules, flyers, or tasks.",
      );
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
      Alert.alert(
        "Permission Required",
        "Please grant photo library access so Before48 can read your screenshot.",
      );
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
    } catch (err) {
      Alert.alert(
        "Calendar Export Failed",
        err instanceof Error ? err.message : "Could not export .ics file.",
      );
    }
  }, []);

  const handleOpenCancelUrl = useCallback(async (item: ItemResponse) => {
    if (!item.cancel_url) {
      return;
    }
    try {
      await Linking.openURL(item.cancel_url);
    } catch {
      Alert.alert("Could Not Open URL", `Unable to open ${item.cancel_url}`);
    }
  }, []);

  const handleToggleCanceled = useCallback(async (item: ItemResponse, nextCanceled: boolean) => {
    // Optimistic update for instant UI responsiveness.
    setItems((prev) =>
      prev.map((entry) =>
        entry.id === item.id ? { ...entry, is_canceled: nextCanceled } : entry,
      ),
    );
    try {
      const updated = await updateItem(item.id, { is_canceled: nextCanceled });
      await syncItemNotification(updated);
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      void getAnalytics()
        .then((refreshed) => setAnalytics(refreshed))
        .catch(() => undefined);
    } catch (err) {
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
      Alert.alert(
        "Update Failed",
        err instanceof Error ? err.message : "Could not update item status.",
      );
    }
  }, []);

  const handleToggleCompleted = useCallback(async (item: ItemResponse, nextCompleted: boolean) => {
    // Optimistic update so swipe-to-complete feels instantaneous.
    setItems((prev) =>
      prev.map((entry) =>
        entry.id === item.id ? { ...entry, is_completed: nextCompleted } : entry,
      ),
    );
    try {
      const updated = await updateItem(item.id, { is_completed: nextCompleted });
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      void getAnalytics()
        .then((refreshed) => setAnalytics(refreshed))
        .catch(() => undefined);
    } catch (err) {
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
      Alert.alert(
        "Update Failed",
        err instanceof Error ? err.message : "Could not update task status.",
      );
    }
  }, []);

  const eventItems = useMemo(
    () => items.filter((item) => item.item_type === "event"),
    [items],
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
      return eventItems;
    }
    if (activeTab === "kill_switch") {
      return killSwitchItems;
    }
    if (activeTab === "calendar") {
      return calendarDayItems;
    }
    return taskItems;
  }, [
    activeTab,
    calendarDayItems,
    eventItems,
    killSwitchItems,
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

  const handleSelectTab = useCallback((tab: ActiveTab) => {
    setSearchOpen(false);
    setSearchQuery("");
    setActiveTab(tab);
  }, []);

  const openAddSheet = () => {
    setAddCaptureMode(activeTab === "task" || (activeTab === "calendar" && calendarTab === "tasks")
      ? "task"
      : "event_or_kill_switch");
    setAddSheetOpen(true);
  };

  const renderCard = useCallback(
    ({ item }: { item: ItemResponse }) => {
      const source = imageSources[item.id] ?? null;
      return (
        <ItemCard
          item={item}
          imageSource={source}
          showCategoryLabel={searchOpen}
          compact={searchOpen}
          onPressCard={() =>
            navigation.navigate("ItemDetail", { itemId: item.id, initialItem: item })
          }
          onPressThumb={() => {
            if (source) {
              setZoomTarget({ title: item.title, source });
            }
          }}
          onExportIcs={() => void handleExportIcs(item)}
          onOpenCancelUrl={() => void handleOpenCancelUrl(item)}
          onToggleCanceled={(nextVal) => void handleToggleCanceled(item, nextVal)}
          onToggleCompleted={(nextVal) => void handleToggleCompleted(item, nextVal)}
        />
      );
    },
    [
      handleExportIcs,
      handleOpenCancelUrl,
      handleToggleCanceled,
      handleToggleCompleted,
      imageSources,
      navigation,
      searchOpen,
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
                textDisabledColor: "#466B6B",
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
                textDisabledColor: "#466B6B",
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
        <Text style={styles.headerTitle}>
          {searchOpen ? "Search" : TAB_TITLES[activeTab]}
        </Text>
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
              <AnalyticsView analytics={analytics} />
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
                onPressItem={(item) =>
                  navigation.navigate("ItemDetail", { itemId: item.id, initialItem: item })
                }
                onPressThumb={(item, source) =>
                  setZoomTarget({ title: item.title, source })
                }
                onToggleCompleted={(item, nextVal) => void handleToggleCompleted(item, nextVal)}
              />
            )}
          </ScrollView>
        ) : (
          <FlatList
            data={listData}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={calendarHeader}
            contentContainerStyle={
              listData.length === 0 && activeTab !== "calendar"
                ? styles.emptyContainer
                : styles.listContent
            }
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} />
            }
            renderItem={renderCard}
            ListEmptyComponent={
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
            }
          />
        )}
      </View>

      <View ref={dockRef} collapsable={false}>
        <BottomNavBar activeTab={activeTab} onSelectTab={handleSelectTab} />
      </View>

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
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerTitle: {
    fontSize: 30,
    fontWeight: "800",
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  headerIcons: {
    flexDirection: "row",
    alignItems: "center",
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
    color: "#466B6B",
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
    borderTopColor: "#245252",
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
    backgroundColor: "rgba(4, 13, 18, 0.78)",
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
    backgroundColor: "rgba(4, 13, 18, 0.72)",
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
});
