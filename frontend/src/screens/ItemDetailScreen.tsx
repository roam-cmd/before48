import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as Linking from "expo-linking";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  createItem,
  deleteItem,
  getItem,
  listItems,
  updateItem,
} from "../api/client";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import { deleteLocalProof, getLocalProofUri } from "../services/localProofStorage";
import { computeKillSwitchSchedule } from "../services/notificationLogic";
import {
  cancelItemNotification,
  syncItemNotification,
} from "../services/notificationService";
import type {
  ItemCreateRequest,
  ItemResponse,
  ItemType,
  ItemUpdateRequest,
  RepeatFrequency,
} from "../types/api";
import {
  formatCardDateTime,
  formatLocalIsoWithOffset,
  getDeviceTimezone,
  isValidHttpUrl,
  normalizeDateOnlyRenewal,
} from "../utils/dateUtils";

type Props = NativeStackScreenProps<RootStackParamList, "ItemDetail">;
type PickerTarget = "event_start" | "event_end" | "charge_date" | "repeat_until";
type PickerMode = "date" | "time";

const REPEAT_OPTIONS: { key: RepeatFrequency; label: string }[] = [
  { key: "none", label: "None" },
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "yearly", label: "Yearly" },
];

function parseInitialDateKey(dateKey?: string): Date {
  if (dateKey) {
    const parts = dateKey.split("-");
    if (parts.length === 3) {
      const y = Number(parts[0]);
      const m = Number(parts[1]) - 1;
      const d = Number(parts[2]);
      if (!Number.isNaN(y) && !Number.isNaN(m) && !Number.isNaN(d)) {
        return new Date(y, m, d, 9, 0, 0, 0);
      }
    }
  }
  const now = new Date();
  now.setMinutes(0, 0, 0);
  return now;
}

export function ItemDetailScreen({ route, navigation }: Props): React.JSX.Element {
  const { itemId, initialItem, initialDateKey, initialItemType } = route.params;
  const isCreateMode = !itemId;

  const defaultDate = useMemo(() => parseInitialDateKey(initialDateKey), [initialDateKey]);

  const [loading, setLoading] = useState<boolean>(!isCreateMode && !initialItem);
  const [saving, setSaving] = useState<boolean>(false);
  const [item, setItem] = useState<ItemResponse | null>(initialItem ?? null);
  const [proofSource, setProofSource] = useState<ProofImageSource | null>(null);
  const [zoomVisible, setZoomVisible] = useState<boolean>(false);
  const [availableEvents, setAvailableEvents] = useState<ItemResponse[]>([]);

  const [itemType, setItemType] = useState<ItemType>(
    initialItem?.item_type ?? initialItemType ?? "event",
  );
  const [title, setTitle] = useState<string>(initialItem?.title ?? "");
  const [isAllDay, setIsAllDay] = useState<boolean>(initialItem?.is_all_day ?? false);
  const [eventStart, setEventStart] = useState<Date>(
    initialItem?.event_start ? new Date(initialItem.event_start) : defaultDate,
  );
  const [eventEnd, setEventEnd] = useState<Date | null>(
    initialItem?.event_end ? new Date(initialItem.event_end) : null,
  );
  const [venue, setVenue] = useState<string>(initialItem?.venue ?? "");
  const [notes, setNotes] = useState<string>(initialItem?.notes ?? "");
  const [chargeDate, setChargeDate] = useState<Date>(
    initialItem?.charge_date ? new Date(initialItem.charge_date) : defaultDate,
  );
  const [cancelUrl, setCancelUrl] = useState<string>(initialItem?.cancel_url ?? "");
  const [isCanceled, setIsCanceled] = useState<boolean>(initialItem?.is_canceled ?? false);
  const [isCompleted, setIsCompleted] = useState<boolean>(initialItem?.is_completed ?? false);
  const [linkedEventId, setLinkedEventId] = useState<string | null>(
    initialItem?.linked_event_id ?? null,
  );

  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>(
    initialItem?.repeat_frequency ?? "none",
  );
  const [repeatIntervalText, setRepeatIntervalText] = useState<string>(
    String(initialItem?.repeat_interval ?? 1),
  );
  const [repeatUntil, setRepeatUntil] = useState<Date | null>(
    initialItem?.repeat_until ? new Date(initialItem.repeat_until) : null,
  );

  const [activePicker, setActivePicker] = useState<{
    target: PickerTarget;
    mode: PickerMode;
  } | null>(null);

  const hydrateForm = useCallback((loaded: ItemResponse) => {
    setItem(loaded);
    setItemType(loaded.item_type);
    setTitle(loaded.title);
    setIsAllDay(loaded.is_all_day);
    setEventStart(loaded.event_start ? new Date(loaded.event_start) : new Date());
    setEventEnd(loaded.event_end ? new Date(loaded.event_end) : null);
    setVenue(loaded.venue ?? "");
    setNotes(loaded.notes ?? "");
    setChargeDate(loaded.charge_date ? new Date(loaded.charge_date) : new Date());
    setCancelUrl(loaded.cancel_url ?? "");
    setIsCanceled(loaded.is_canceled);
    setIsCompleted(loaded.is_completed);
    setLinkedEventId(loaded.linked_event_id);
    setRepeatFrequency(loaded.repeat_frequency);
    setRepeatIntervalText(String(loaded.repeat_interval));
    setRepeatUntil(loaded.repeat_until ? new Date(loaded.repeat_until) : null);
  }, []);

  useEffect(() => {
    let active = true;
    const loadEvents = async () => {
      try {
        const res = await listItems({ itemType: "event" });
        if (active) {
          setAvailableEvents(res.items);
        }
      } catch {
        // Non-blocking: task can still be saved without linking an event.
      }
    };
    void loadEvents();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isCreateMode || !itemId) {
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const fetched = initialItem ?? (await getItem(itemId));
        if (!active) {
          return;
        }
        hydrateForm(fetched);
        const localUri = getLocalProofUri(fetched.id);
        if (active && localUri) {
          setProofSource({ uri: localUri });
        }
      } catch (err) {
        if (active) {
          Alert.alert(
            "Error",
            err instanceof Error ? err.message : "Could not load item.",
          );
          navigation.goBack();
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [hydrateForm, initialItem, isCreateMode, itemId, navigation]);

  const handleSwitchType = (nextType: ItemType) => {
    if (nextType === itemType) {
      return;
    }
    if (nextType === "kill_switch") {
      setChargeDate(isAllDay ? normalizeDateOnlyRenewal(eventStart) : eventStart);
    } else if (itemType === "kill_switch") {
      setEventStart(chargeDate);
    }
    setItemType(nextType);
  };

  const handlePickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    const current = activePicker;
    if (Platform.OS === "android") {
      setActivePicker(null);
    }
    if (!current || event.type === "dismissed" || !selected) {
      return;
    }

    const applyValue = (base: Date): Date => {
      const next = new Date(base.getTime());
      if (current.mode === "date") {
        next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
      } else {
        next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
      }
      return next;
    };

    if (current.target === "event_start") {
      setEventStart(applyValue(eventStart));
    } else if (current.target === "event_end") {
      setEventEnd(applyValue(eventEnd ?? eventStart));
    } else if (current.target === "repeat_until") {
      const endOfDay = applyValue(repeatUntil ?? eventStart);
      endOfDay.setHours(23, 59, 59, 0);
      setRepeatUntil(endOfDay);
    } else {
      const updated = applyValue(chargeDate);
      setChargeDate(isAllDay ? normalizeDateOnlyRenewal(updated) : updated);
    }
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      Alert.alert("Validation Error", "Title cannot be empty.");
      return;
    }
    if (
      (itemType === "event" || itemType === "task") &&
      eventEnd &&
      eventEnd.getTime() < eventStart.getTime()
    ) {
      Alert.alert("Validation Error", "End time cannot precede start time.");
      return;
    }
    const trimmedUrl = cancelUrl.trim();
    if (itemType === "kill_switch" && trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      Alert.alert("Validation Error", "Enter a valid http:// or https:// cancellation URL.");
      return;
    }

    const parsedInterval = Number.parseInt(repeatIntervalText.trim(), 10);
    if (
      repeatFrequency !== "none" &&
      (Number.isNaN(parsedInterval) || parsedInterval < 1 || parsedInterval > 365)
    ) {
      Alert.alert("Validation Error", "Repeat interval must be a number between 1 and 365.");
      return;
    }
    const safeInterval = repeatFrequency === "none" ? 1 : parsedInterval;
    const effectiveRepeatUntil =
      repeatFrequency === "none" || !repeatUntil
        ? null
        : formatLocalIsoWithOffset(repeatUntil);

    setSaving(true);
    try {
      let saved: ItemResponse;
      if (isCreateMode || !itemId) {
        const createPayload: ItemCreateRequest = {
          item_type: itemType,
          title: trimmedTitle,
          timezone: getDeviceTimezone(),
          is_all_day: isAllDay,
          notes: notes.trim() ? notes.trim() : null,
          repeat_frequency: repeatFrequency,
          repeat_interval: safeInterval,
          repeat_until: effectiveRepeatUntil,
        };
        if (itemType === "event") {
          createPayload.event_start = formatLocalIsoWithOffset(eventStart);
          createPayload.event_end = eventEnd ? formatLocalIsoWithOffset(eventEnd) : null;
          createPayload.venue = venue.trim() ? venue.trim() : null;
        } else if (itemType === "task") {
          createPayload.event_start = formatLocalIsoWithOffset(eventStart);
          createPayload.event_end = eventEnd ? formatLocalIsoWithOffset(eventEnd) : null;
          createPayload.is_completed = isCompleted;
          createPayload.linked_event_id = linkedEventId;
        } else {
          const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
          createPayload.charge_date = formatLocalIsoWithOffset(effectiveCharge);
          createPayload.cancel_url = trimmedUrl || null;
          createPayload.is_canceled = isCanceled;
        }
        saved = await createItem(createPayload);
      } else {
        const updatePayload: ItemUpdateRequest = {
          item_type: itemType,
          title: trimmedTitle,
          is_all_day: isAllDay,
          notes: notes.trim() ? notes.trim() : null,
          repeat_frequency: repeatFrequency,
          repeat_interval: safeInterval,
          repeat_until: effectiveRepeatUntil,
        };
        if (itemType === "event") {
          updatePayload.event_start = formatLocalIsoWithOffset(eventStart);
          updatePayload.event_end = eventEnd ? formatLocalIsoWithOffset(eventEnd) : null;
          updatePayload.venue = venue.trim() ? venue.trim() : null;
        } else if (itemType === "task") {
          updatePayload.event_start = formatLocalIsoWithOffset(eventStart);
          updatePayload.event_end = eventEnd ? formatLocalIsoWithOffset(eventEnd) : null;
          updatePayload.is_completed = isCompleted;
          updatePayload.linked_event_id = linkedEventId;
        } else {
          const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
          updatePayload.charge_date = formatLocalIsoWithOffset(effectiveCharge);
          updatePayload.cancel_url = trimmedUrl || null;
          updatePayload.is_canceled = isCanceled;
        }
        saved = await updateItem(itemId, updatePayload);
      }

      const alertResult = await syncItemNotification(saved);
      if (saved.item_type === "kill_switch" && alertResult === "permission_denied") {
        Alert.alert(
          "Notifications Disabled",
          "Item saved, but notification permission is disabled for 48h alerts.",
        );
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert(
        "Save Failed",
        err instanceof Error ? err.message : "Could not save changes.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportIcs = async () => {
    if (!itemId) {
      return;
    }
    try {
      await exportItemIcs(itemId);
    } catch (err) {
      Alert.alert(
        "Calendar Export Failed",
        err instanceof Error ? err.message : "Could not export .ics file.",
      );
    }
  };

  const handleOpenCancelUrl = async () => {
    const trimmed = cancelUrl.trim();
    if (!trimmed) {
      Alert.alert("No URL", "Add a cancellation URL first.");
      return;
    }
    const normalized = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
    try {
      await Linking.openURL(normalized);
    } catch {
      Alert.alert("Could Not Open URL", `Unable to open ${normalized}`);
    }
  };

  const handleDelete = () => {
    if (!itemId) {
      return;
    }
    Alert.alert("Delete Item", "Remove this item and its local screenshot?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await deleteItem(itemId);
              deleteLocalProof(itemId);
              await cancelItemNotification(itemId);
              navigation.goBack();
            } catch (err) {
              Alert.alert(
                "Delete Failed",
                err instanceof Error ? err.message : "Could not delete item.",
              );
            }
          })();
        },
      },
    ]);
  };

  const scheduleSummary = useMemo(() => {
    if (itemType !== "kill_switch") {
      return null;
    }
    const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
    const parsedInt = Number.parseInt(repeatIntervalText.trim(), 10);
    const plan = computeKillSwitchSchedule({
      item_type: "kill_switch",
      is_canceled: isCanceled,
      charge_date: effectiveCharge.toISOString(),
      is_all_day: isAllDay,
      repeat_frequency: repeatFrequency,
      repeat_interval: Number.isNaN(parsedInt) ? 1 : Math.max(1, parsedInt),
      repeat_until: repeatUntil ? repeatUntil.toISOString() : null,
    });
    if (plan.kind === "none") {
      return isCanceled ? "Canceled — 48h alert dismissed." : "No alert scheduled.";
    }
    if (plan.kind === "past_due") {
      return "Charge date is overdue — no alert scheduled.";
    }
    if (plan.kind === "urgent") {
      return `Urgent (<48h left): reminder scheduled for ${plan.triggerAt.toLocaleString()}`;
    }
    return `48h Kill Switch alert scheduled for ${plan.triggerAt.toLocaleString()}`;
  }, [chargeDate, isAllDay, isCanceled, itemType, repeatFrequency, repeatIntervalText, repeatUntil]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#93B1A6" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {!isCreateMode ? (
          <Pressable
            style={styles.proofBanner}
            onPress={() => {
              if (proofSource) {
                setZoomVisible(true);
              }
            }}
          >
            {proofSource ? (
              <Image source={proofSource} style={styles.proofImage} resizeMode="cover" />
            ) : (
              <View style={styles.proofPlaceholder} />
            )}
            <View style={styles.proofOverlay}>
              <Text style={styles.proofOverlayText}>
                {proofSource ? "Tap to zoom screenshot proof" : "No local screenshot on this device"}
              </Text>
              {item?.provider_used ? (
                <Text style={styles.providerTag}>Extracted via {item.provider_used}</Text>
              ) : null}
            </View>
          </Pressable>
        ) : null}

        <Text style={styles.label}>Flow Type</Text>
        <View style={styles.typeRow}>
          <Pressable
            style={[styles.typeBtn, itemType === "event" && styles.typeBtnEventActive]}
            onPress={() => handleSwitchType("event")}
          >
            <Text style={[styles.typeText, itemType === "event" && styles.typeTextActive]}>
              Event
            </Text>
          </Pressable>
          <Pressable
            style={[styles.typeBtn, itemType === "task" && styles.typeBtnTaskActive]}
            onPress={() => handleSwitchType("task")}
          >
            <Text style={[styles.typeText, itemType === "task" && styles.typeTextActive]}>
              Task
            </Text>
          </Pressable>
          <Pressable
            style={[styles.typeBtn, itemType === "kill_switch" && styles.typeBtnKillActive]}
            onPress={() => handleSwitchType("kill_switch")}
          >
            <Text
              style={[styles.typeText, itemType === "kill_switch" && styles.typeTextActive]}
            >
              Kill Switch
            </Text>
          </Pressable>
        </View>

        <Text style={styles.label}>
          {itemType === "event"
            ? "Event Title"
            : itemType === "task"
              ? "Task Title"
              : "Service / Subscription"}
        </Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Title"
          placeholderTextColor="#6F9488"
        />

        <View style={styles.switchRow}>
          <Text style={styles.label}>All-Day / Date Only</Text>
          <Switch value={isAllDay} onValueChange={setIsAllDay} />
        </View>

        {itemType === "event" ? (
          <>
            <Text style={styles.label}>Start</Text>
            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {formatCardDateTime(eventStart.toISOString(), isAllDay)}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "event_start", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>Date</Text>
                </Pressable>
                {!isAllDay ? (
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => setActivePicker({ target: "event_start", mode: "time" })}
                  >
                    <Text style={styles.smallBtnText}>Time</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <Text style={styles.label}>End (Optional)</Text>
            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {eventEnd ? formatCardDateTime(eventEnd.toISOString(), isAllDay) : "Default (+1 hour)"}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "event_end", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>Date</Text>
                </Pressable>
                {!isAllDay ? (
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => setActivePicker({ target: "event_end", mode: "time" })}
                  >
                    <Text style={styles.smallBtnText}>Time</Text>
                  </Pressable>
                ) : null}
                {eventEnd ? (
                  <Pressable style={styles.clearBtn} onPress={() => setEventEnd(null)}>
                    <Text style={styles.clearBtnText}>Clear</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <Text style={styles.label}>Venue / Location</Text>
            <TextInput
              style={styles.input}
              value={venue}
              onChangeText={setVenue}
              placeholder="Optional venue or address"
              placeholderTextColor="#6F9488"
            />
          </>
        ) : itemType === "task" ? (
          <>
            <Text style={styles.label}>Due Date / Start</Text>
            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {formatCardDateTime(eventStart.toISOString(), isAllDay)}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "event_start", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>Date</Text>
                </Pressable>
                {!isAllDay ? (
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => setActivePicker({ target: "event_start", mode: "time" })}
                  >
                    <Text style={styles.smallBtnText}>Time</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {!isAllDay ? (
              <>
                <Text style={styles.label}>End Time (Optional)</Text>
                <View style={styles.dateRow}>
                  <Text style={styles.dateValue}>
                    {eventEnd
                      ? formatCardDateTime(eventEnd.toISOString(), false)
                      : "No end time"}
                  </Text>
                  <View style={styles.dateBtns}>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => setActivePicker({ target: "event_end", mode: "time" })}
                    >
                      <Text style={styles.smallBtnText}>Time</Text>
                    </Pressable>
                    {eventEnd ? (
                      <Pressable style={styles.clearBtn} onPress={() => setEventEnd(null)}>
                        <Text style={styles.clearBtnText}>Clear</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </>
            ) : null}

            <View style={styles.switchRow}>
              <Text style={styles.label}>Mark Done</Text>
              <Switch value={isCompleted} onValueChange={setIsCompleted} />
            </View>

            {availableEvents.length > 0 ? (
              <>
                <Text style={styles.label}>Link to Event (Optional)</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.repeatRow}
                >
                  <Pressable
                    style={[
                      styles.repeatPill,
                      linkedEventId === null && styles.repeatPillActive,
                    ]}
                    onPress={() => setLinkedEventId(null)}
                  >
                    <Text
                      style={[
                        styles.repeatPillText,
                        linkedEventId === null && styles.repeatPillTextActive,
                      ]}
                    >
                      None
                    </Text>
                  </Pressable>
                  {availableEvents.map((ev) => {
                    const selected = linkedEventId === ev.id;
                    return (
                      <Pressable
                        key={ev.id}
                        style={[styles.repeatPill, selected && styles.repeatPillActive]}
                        onPress={() => setLinkedEventId(ev.id)}
                      >
                        <Text
                          style={[
                            styles.repeatPillText,
                            selected && styles.repeatPillTextActive,
                          ]}
                        >
                          {ev.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            ) : null}
          </>
        ) : (
          <>
            <Text style={styles.label}>Charge / Renewal Date</Text>
            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {formatCardDateTime(chargeDate.toISOString(), isAllDay)}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "charge_date", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>Date</Text>
                </Pressable>
                {!isAllDay ? (
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => setActivePicker({ target: "charge_date", mode: "time" })}
                  >
                    <Text style={styles.smallBtnText}>Time</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <Text style={styles.label}>Cancellation URL</Text>
            <TextInput
              style={styles.input}
              value={cancelUrl}
              onChangeText={setCancelUrl}
              placeholder="https://example.com/account/cancel"
              placeholderTextColor="#6F9488"
              autoCapitalize="none"
              keyboardType="url"
            />

            <View style={styles.switchRow}>
              <Text style={styles.label}>Mark Canceled</Text>
              <Switch value={isCanceled} onValueChange={setIsCanceled} />
            </View>

            {scheduleSummary ? (
              <View style={styles.alertInfoBox}>
                <Text style={styles.alertInfoText}>{scheduleSummary}</Text>
              </View>
            ) : null}
          </>
        )}

        <Text style={styles.label}>Repeat / Recurrence</Text>
        <View style={styles.repeatRow}>
          {REPEAT_OPTIONS.map((opt) => {
            const active = repeatFrequency === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.repeatPill, active && styles.repeatPillActive]}
                onPress={() => setRepeatFrequency(opt.key)}
              >
                <Text style={[styles.repeatPillText, active && styles.repeatPillTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {repeatFrequency !== "none" ? (
          <View style={styles.repeatConfigBox}>
            <View style={styles.intervalRow}>
              <Text style={styles.intervalLabel}>Repeat every</Text>
              <TextInput
                style={styles.intervalInput}
                value={repeatIntervalText}
                onChangeText={setRepeatIntervalText}
                keyboardType="number-pad"
                maxLength={3}
              />
              <Text style={styles.intervalLabel}>
                {repeatFrequency === "daily"
                  ? "day(s)"
                  : repeatFrequency === "weekly"
                    ? "week(s)"
                    : repeatFrequency === "monthly"
                      ? "month(s)"
                      : "year(s)"}
              </Text>
            </View>

            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {repeatUntil
                  ? `Until: ${formatCardDateTime(repeatUntil.toISOString(), true)}`
                  : "Repeats indefinitely"}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "repeat_until", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>End Date</Text>
                </Pressable>
                {repeatUntil ? (
                  <Pressable style={styles.clearBtn} onPress={() => setRepeatUntil(null)}>
                    <Text style={styles.clearBtnText}>Clear</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}

        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional notes"
          placeholderTextColor="#6F9488"
          multiline
        />

        <View style={styles.primaryActions}>
          <Pressable
            style={[styles.saveBtn, saving && styles.btnDisabled]}
            onPress={() => void handleSave()}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.saveBtnText}>
                {isCreateMode ? "Create Item" : "Save Changes"}
              </Text>
            )}
          </Pressable>

          {!isCreateMode && itemType === "event" ? (
            <Pressable style={styles.icsBtn} onPress={() => void handleExportIcs()}>
              <Text style={styles.icsBtnText}>Export .ics</Text>
            </Pressable>
          ) : !isCreateMode && itemType === "kill_switch" ? (
            <Pressable style={styles.cancelBtn} onPress={() => void handleOpenCancelUrl()}>
              <Text style={styles.cancelBtnText}>Open Cancel Page</Text>
            </Pressable>
          ) : null}

          {!isCreateMode ? (
            <Pressable style={styles.deleteBtn} onPress={handleDelete}>
              <Text style={styles.deleteBtnText}>Delete Item</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>

      {activePicker ? (
        <DateTimePicker
          value={
            activePicker.target === "event_start"
              ? eventStart
              : activePicker.target === "event_end"
                ? (eventEnd ?? eventStart)
                : activePicker.target === "repeat_until"
                  ? (repeatUntil ?? eventStart)
                  : chargeDate
          }
          mode={activePicker.mode}
          is24Hour={false}
          onChange={handlePickerChange}
        />
      ) : null}

      <ProofZoomModal
        visible={zoomVisible}
        source={proofSource}
        title={title || "Screenshot Proof"}
        onClose={() => setZoomVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#040D12",
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#040D12",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  proofBanner: {
    height: 150,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    marginBottom: 16,
  },
  proofImage: {
    width: "100%",
    height: "100%",
    opacity: 0.85,
  },
  proofPlaceholder: {
    flex: 1,
    backgroundColor: "#0B1F22",
  },
  proofOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(4, 13, 18, 0.78)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  proofOverlayText: {
    color: "#F0F7F4",
    fontSize: 12,
    fontWeight: "600",
  },
  providerTag: {
    color: "#93B1A6",
    fontSize: 11,
    fontWeight: "600",
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#93B1A6",
    marginBottom: 6,
    marginTop: 10,
  },
  typeRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 6,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    alignItems: "center",
  },
  typeBtnEventActive: {
    backgroundColor: "#5C8374",
    borderColor: "#93B1A6",
  },
  typeBtnTaskActive: {
    backgroundColor: "#7C3AED",
    borderColor: "#C4B5FD",
  },
  typeBtnKillActive: {
    backgroundColor: "#E11D48",
    borderColor: "#FDA4AF",
  },
  typeText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#93B1A6",
  },
  typeTextActive: {
    color: "#FFFFFF",
  },
  input: {
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#F0F7F4",
  },
  notesInput: {
    minHeight: 76,
    textAlignVertical: "top",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  dateRow: {
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  dateValue: {
    flex: 1,
    fontSize: 14,
    color: "#F0F7F4",
    fontWeight: "500",
  },
  dateBtns: {
    flexDirection: "row",
    gap: 6,
  },
  smallBtn: {
    backgroundColor: "#0B1F22",
    borderWidth: 1,
    borderColor: "#5C8374",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#F0F7F4",
  },
  clearBtn: {
    backgroundColor: "#451A1A",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FCA5A5",
  },
  repeatRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 8,
  },
  repeatPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
  },
  repeatPillActive: {
    backgroundColor: "#5C8374",
    borderColor: "#93B1A6",
  },
  repeatPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#93B1A6",
  },
  repeatPillTextActive: {
    color: "#FFFFFF",
  },
  repeatConfigBox: {
    gap: 8,
    marginBottom: 4,
  },
  intervalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  intervalLabel: {
    fontSize: 14,
    color: "#93B1A6",
    fontWeight: "600",
  },
  intervalInput: {
    minWidth: 48,
    textAlign: "center",
    backgroundColor: "#0B1F22",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: "700",
    color: "#F0F7F4",
  },
  alertInfoBox: {
    backgroundColor: "#0B1F22",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  alertInfoText: {
    fontSize: 12,
    color: "#93B1A6",
    fontWeight: "500",
  },
  primaryActions: {
    marginTop: 22,
    gap: 10,
  },
  saveBtn: {
    backgroundColor: "#5C8374",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  icsBtn: {
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#93B1A6",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  icsBtnText: {
    color: "#F0F7F4",
    fontSize: 15,
    fontWeight: "700",
  },
  cancelBtn: {
    backgroundColor: "#E11D48",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  cancelBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  deleteBtn: {
    backgroundColor: "#2A1215",
    borderWidth: 1,
    borderColor: "#7F1D1D",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  deleteBtnText: {
    color: "#FCA5A5",
    fontSize: 14,
    fontWeight: "700",
  },
});
