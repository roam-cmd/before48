import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as Linking from "expo-linking";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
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
import { ConfirmModal, type ConfirmModalTone } from "../components/ConfirmModal";
import { FocusTimerModal } from "../components/FocusTimerModal";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import { deleteLocalProof, getLocalProofUri } from "../services/localProofStorage";
import {
  computeEventReminderSchedule,
  computeKillSwitchSchedule,
  DEFAULT_KILL_SWITCH_LEAD_HOURS,
  formatLeadTimeLabel,
  KILL_SWITCH_LEAD_PRESETS,
} from "../services/notificationLogic";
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
  formatDateTime12h,
  formatLocalIsoWithOffset,
  getDeviceTimezone,
  isValidHttpUrl,
  normalizeDateOnlyRenewal,
} from "../utils/dateUtils";

type Props = NativeStackScreenProps<RootStackParamList, "ItemDetail">;
type PickerTarget = "event_start" | "event_end" | "deadline_at" | "charge_date" | "repeat_until";
type PickerMode = "date" | "time";
type TaskTimingMode = "any_time" | "time_block" | "timer";

const TIME_LIMIT_PRESETS = [15, 30, 45, 60, 90] as const;

function deriveTaskTimingMode(
  item: Pick<ItemResponse, "is_all_day" | "time_limit_minutes"> | null | undefined,
): TaskTimingMode {
  if (!item) {
    return "any_time";
  }
  if (typeof item.time_limit_minutes === "number" && item.time_limit_minutes > 0) {
    return "timer";
  }
  return item.is_all_day ? "any_time" : "time_block";
}

const REPEAT_OPTIONS: { key: RepeatFrequency; label: string }[] = [
  { key: "none", label: "None" },
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "yearly", label: "Yearly" },
];

function sameEpochSeconds(date: Date | null, iso: string | null | undefined): boolean {
  if (!date && !iso) {
    return true;
  }
  if (!date || !iso) {
    return false;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return Math.floor(date.getTime() / 1000) === Math.floor(parsed.getTime() / 1000);
}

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
  const [availableTasks, setAvailableTasks] = useState<ItemResponse[]>([]);
  const [timerOpen, setTimerOpen] = useState<boolean>(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const [itemType, setItemType] = useState<ItemType>(
    initialItem?.item_type ?? initialItemType ?? "event",
  );
  const [title, setTitle] = useState<string>(initialItem?.title ?? "");
  const [isAllDay, setIsAllDay] = useState<boolean>(
    initialItem ? initialItem.is_all_day : initialItemType === "task",
  );
  const [taskTimingMode, setTaskTimingMode] = useState<TaskTimingMode>(() =>
    deriveTaskTimingMode(initialItem),
  );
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
  const [alertLeadHours, setAlertLeadHours] = useState<number>(
    initialItem?.alert_lead_hours ?? DEFAULT_KILL_SWITCH_LEAD_HOURS,
  );
  const [customLeadDaysText, setCustomLeadDaysText] = useState<string>("");
  const [isCanceled, setIsCanceled] = useState<boolean>(initialItem?.is_canceled ?? false);
  const [isCompleted, setIsCompleted] = useState<boolean>(initialItem?.is_completed ?? false);
  const [linkedEventId, setLinkedEventId] = useState<string | null>(
    initialItem?.linked_event_id ?? null,
  );
  const [linkedTaskId, setLinkedTaskId] = useState<string | null>(
    initialItem?.linked_task_id ?? null,
  );
  const [deadlineAt, setDeadlineAt] = useState<Date | null>(
    initialItem?.deadline_at ? new Date(initialItem.deadline_at) : null,
  );
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number | null>(
    initialItem?.time_limit_minutes ?? null,
  );
  const [customMinutesText, setCustomMinutesText] = useState<string>(
    initialItem?.time_limit_minutes &&
      !(TIME_LIMIT_PRESETS as readonly number[]).includes(initialItem.time_limit_minutes)
      ? String(initialItem.time_limit_minutes)
      : "",
  );
  const [dialog, setDialog] = useState<{
    title: string;
    message: string;
    tone: ConfirmModalTone;
    confirmLabel: string;
    cancelLabel: string | null;
    onConfirm: () => void;
  } | null>(null);
  const allowLeaveRef = useRef<boolean>(false);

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
    setTaskTimingMode(deriveTaskTimingMode(loaded));
    setEventStart(loaded.event_start ? new Date(loaded.event_start) : new Date());
    setEventEnd(loaded.event_end ? new Date(loaded.event_end) : null);
    setVenue(loaded.venue ?? "");
    setNotes(loaded.notes ?? "");
    setChargeDate(loaded.charge_date ? new Date(loaded.charge_date) : new Date());
    setCancelUrl(loaded.cancel_url ?? "");
    setAlertLeadHours(loaded.alert_lead_hours ?? DEFAULT_KILL_SWITCH_LEAD_HOURS);
    setCustomLeadDaysText("");
    setIsCanceled(loaded.is_canceled);
    setIsCompleted(loaded.is_completed);
    setLinkedEventId(loaded.linked_event_id);
    setLinkedTaskId(loaded.linked_task_id ?? null);
    setDeadlineAt(loaded.deadline_at ? new Date(loaded.deadline_at) : null);
    setTimeLimitMinutes(loaded.time_limit_minutes ?? null);
    setCustomMinutesText(
      loaded.time_limit_minutes &&
        !(TIME_LIMIT_PRESETS as readonly number[]).includes(loaded.time_limit_minutes)
        ? String(loaded.time_limit_minutes)
        : "",
    );
    setRepeatFrequency(loaded.repeat_frequency);
    setRepeatIntervalText(String(loaded.repeat_interval));
    setRepeatUntil(loaded.repeat_until ? new Date(loaded.repeat_until) : null);
  }, []);

  useEffect(() => {
    let active = true;
    const loadParents = async () => {
      try {
        const [evRes, taskRes] = await Promise.all([
          listItems({ itemType: "event" }),
          listItems({ itemType: "task" }),
        ]);
        if (active) {
          setAvailableEvents(evRes.items);
          setAvailableTasks(taskRes.items.filter((t) => t.id !== itemId));
        }
      } catch {
        // Non-blocking: task can still be saved without linking a parent.
      }
    };
    void loadParents();
    return () => {
      active = false;
    };
  }, [itemId]);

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
          setDialog({
            title: "Could Not Load Item",
            message: err instanceof Error ? err.message : "Could not load item.",
            tone: "warning",
            confirmLabel: "Go Back",
            cancelLabel: null,
            onConfirm: () => {
              setDialog(null);
              allowLeaveRef.current = true;
              navigation.goBack();
            },
          });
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

  const handleSelectTaskTiming = (mode: TaskTimingMode) => {
    setTaskTimingMode(mode);
    if (mode === "any_time") {
      setIsAllDay(true);
      setEventEnd(null);
      setTimeLimitMinutes(null);
      setCustomMinutesText("");
    } else if (mode === "time_block") {
      setIsAllDay(false);
      setTimeLimitMinutes(null);
      setCustomMinutesText("");
    } else {
      setIsAllDay(true);
      setEventEnd(null);
      if (!timeLimitMinutes) {
        setTimeLimitMinutes(30);
        setCustomMinutesText("");
      }
    }
  };

  const handleSwitchType = (nextType: ItemType) => {
    if (nextType === itemType) {
      return;
    }
    if (nextType === "kill_switch") {
      setChargeDate(isAllDay ? normalizeDateOnlyRenewal(eventStart) : eventStart);
    } else if (itemType === "kill_switch") {
      setEventStart(chargeDate);
    }
    if (nextType === "task") {
      handleSelectTaskTiming(
        timeLimitMinutes ? "timer" : isAllDay ? "any_time" : "time_block",
      );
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
    } else if (current.target === "deadline_at") {
      setDeadlineAt(applyValue(deadlineAt ?? eventStart));
    } else if (current.target === "repeat_until") {
      const endOfDay = applyValue(repeatUntil ?? eventStart);
      endOfDay.setHours(23, 59, 59, 0);
      setRepeatUntil(endOfDay);
    } else {
      const updated = applyValue(chargeDate);
      setChargeDate(isAllDay ? normalizeDateOnlyRenewal(updated) : updated);
    }
  };

  const isDirty = useMemo(() => {
    if (isCreateMode) {
      return (
        title.trim().length > 0 ||
        notes.trim().length > 0 ||
        venue.trim().length > 0 ||
        cancelUrl.trim().length > 0 ||
        eventEnd !== null ||
        deadlineAt !== null ||
        timeLimitMinutes !== null ||
        repeatFrequency !== "none" ||
        repeatUntil !== null ||
        linkedEventId !== null ||
        linkedTaskId !== null ||
        Math.floor(eventStart.getTime() / 1000) !== Math.floor(defaultDate.getTime() / 1000) ||
        Math.floor(chargeDate.getTime() / 1000) !== Math.floor(defaultDate.getTime() / 1000)
      );
    }
    if (!item) {
      return false;
    }
    const startChanged =
      itemType === "kill_switch"
        ? !sameEpochSeconds(chargeDate, item.charge_date)
        : !sameEpochSeconds(eventStart, item.event_start);
    const endChanged =
      itemType === "kill_switch" ? false : !sameEpochSeconds(eventEnd, item.event_end);

    return (
      itemType !== item.item_type ||
      title.trim() !== item.title ||
      isAllDay !== item.is_all_day ||
      (itemType === "task" && taskTimingMode !== deriveTaskTimingMode(item)) ||
      startChanged ||
      endChanged ||
      venue.trim() !== (item.venue ?? "") ||
      notes.trim() !== (item.notes ?? "") ||
      cancelUrl.trim() !== (item.cancel_url ?? "") ||
      alertLeadHours !== (item.alert_lead_hours ?? DEFAULT_KILL_SWITCH_LEAD_HOURS) ||
      isCanceled !== item.is_canceled ||
      isCompleted !== item.is_completed ||
      linkedEventId !== item.linked_event_id ||
      linkedTaskId !== (item.linked_task_id ?? null) ||
      !sameEpochSeconds(deadlineAt, item.deadline_at) ||
      timeLimitMinutes !== (item.time_limit_minutes ?? null) ||
      repeatFrequency !== item.repeat_frequency ||
      repeatIntervalText.trim() !== String(item.repeat_interval) ||
      !sameEpochSeconds(repeatUntil, item.repeat_until)
    );
  }, [
    alertLeadHours,
    cancelUrl,
    chargeDate,
    deadlineAt,
    defaultDate,
    eventEnd,
    eventStart,
    isAllDay,
    isCanceled,
    isCompleted,
    isCreateMode,
    item,
    itemType,
    linkedEventId,
    linkedTaskId,
    notes,
    repeatFrequency,
    repeatIntervalText,
    repeatUntil,
    taskTimingMode,
    timeLimitMinutes,
    title,
    venue,
  ]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (e) => {
      if (allowLeaveRef.current || !isDirty || saving) {
        return;
      }
      e.preventDefault();
      setDialog({
        title: "Discard Unsaved Changes?",
        message: "You have unsaved edits on this item. Leave without saving?",
        tone: "warning",
        confirmLabel: "Discard",
        cancelLabel: "Keep Editing",
        onConfirm: () => {
          setDialog(null);
          allowLeaveRef.current = true;
          navigation.dispatch(e.data.action);
        },
      });
    });
    return unsubscribe;
  }, [isDirty, navigation, saving]);

  const performSave = async () => {
    const trimmedTitle = title.trim();
    const trimmedUrl = cancelUrl.trim();
    const parsedInterval = Number.parseInt(repeatIntervalText.trim(), 10);
    const safeInterval = repeatFrequency === "none" ? 1 : parsedInterval;
    const effectiveRepeatUntil =
      repeatFrequency === "none" || !repeatUntil
        ? null
        : formatLocalIsoWithOffset(repeatUntil);

    setSaving(true);
    setDialog(null);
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
          createPayload.is_completed = isCompleted;
        } else if (itemType === "task") {
          createPayload.event_start = formatLocalIsoWithOffset(eventStart);
          createPayload.event_end =
            taskTimingMode === "time_block" && eventEnd
              ? formatLocalIsoWithOffset(eventEnd)
              : null;
          createPayload.is_completed = isCompleted;
          createPayload.linked_event_id = linkedEventId;
          createPayload.linked_task_id = linkedEventId ? null : linkedTaskId;
          createPayload.deadline_at =
            repeatFrequency === "none" && deadlineAt
              ? formatLocalIsoWithOffset(deadlineAt)
              : null;
          createPayload.time_limit_minutes =
            taskTimingMode === "timer" ? timeLimitMinutes : null;
        } else {
          const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
          createPayload.charge_date = formatLocalIsoWithOffset(effectiveCharge);
          createPayload.cancel_url = trimmedUrl || null;
          createPayload.alert_lead_hours = alertLeadHours;
          createPayload.is_canceled = isCanceled;
          createPayload.is_completed = repeatFrequency === "none" ? isCompleted : false;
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
          updatePayload.is_completed = isCompleted;
        } else if (itemType === "task") {
          updatePayload.event_start = formatLocalIsoWithOffset(eventStart);
          updatePayload.event_end =
            taskTimingMode === "time_block" && eventEnd
              ? formatLocalIsoWithOffset(eventEnd)
              : null;
          updatePayload.is_completed = isCompleted;
          updatePayload.linked_event_id = linkedEventId;
          updatePayload.linked_task_id = linkedEventId ? null : linkedTaskId;
          updatePayload.deadline_at =
            repeatFrequency === "none" && deadlineAt
              ? formatLocalIsoWithOffset(deadlineAt)
              : null;
          updatePayload.time_limit_minutes =
            taskTimingMode === "timer" ? timeLimitMinutes : null;
        } else {
          const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
          updatePayload.charge_date = formatLocalIsoWithOffset(effectiveCharge);
          updatePayload.cancel_url = trimmedUrl || null;
          updatePayload.alert_lead_hours = alertLeadHours;
          updatePayload.is_canceled = isCanceled;
          updatePayload.is_completed = repeatFrequency === "none" ? isCompleted : false;
        }
        saved = await updateItem(itemId, updatePayload);
      }

      const alertResult = await syncItemNotification(saved);
      allowLeaveRef.current = true;
      if (
        (saved.item_type === "kill_switch" || saved.item_type === "event") &&
        alertResult === "permission_denied"
      ) {
        setDialog({
          title: "Notifications Disabled",
          message:
            "Item saved, but notification permission is disabled. Enable notifications in Settings to receive reminders.",
          tone: "info",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => {
            setDialog(null);
            navigation.goBack();
          },
        });
        return;
      }
      navigation.goBack();
    } catch (err) {
      setDialog({
        title: "Save Failed",
        message: err instanceof Error ? err.message : "Could not save changes.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setSaving(false);
    }
  };

  const oneTimeParentCeiling = useMemo(() => {
    if (itemType !== "task" || !linkedTaskId) {
      return null;
    }
    const parent = availableTasks.find((t) => t.id === linkedTaskId);
    if (!parent || parent.repeat_frequency !== "none") {
      return null;
    }
    const ceilingIso = parent.deadline_at ?? parent.event_start;
    if (!ceilingIso) {
      return null;
    }
    const parsed = new Date(ceilingIso);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    const isDateOnly = !parent.deadline_at && parent.is_all_day;
    const maxDate = isDateOnly
      ? new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 23, 59, 59, 999)
      : parsed;
    return {
      maxDate,
      isDateOnly,
      parentTitle: parent.title,
    };
  }, [availableTasks, itemType, linkedTaskId]);

  const handleSave = () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setDialog({
        title: "Validation Error",
        message: "Title cannot be empty.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    if (
      (itemType === "event" || itemType === "task") &&
      eventEnd &&
      eventEnd.getTime() < eventStart.getTime()
    ) {
      setDialog({
        title: "Validation Error",
        message: "End time cannot precede start time.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    if (itemType === "task" && oneTimeParentCeiling) {
      const capMs = oneTimeParentCeiling.maxDate.getTime();
      const capLabel = formatCardDateTime(
        oneTimeParentCeiling.maxDate.toISOString(),
        oneTimeParentCeiling.isDateOnly,
      );
      if (eventStart.getTime() > capMs) {
        setDialog({
          title: "Date Exceeds Parent Task",
          message: `Sub-tasks under "${oneTimeParentCeiling.parentTitle}" must be scheduled on or before ${capLabel}.`,
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
      if (taskTimingMode === "time_block" && eventEnd && eventEnd.getTime() > capMs) {
        setDialog({
          title: "End Time Exceeds Parent Task",
          message: `Sub-task end time cannot surpass "${oneTimeParentCeiling.parentTitle}" (${capLabel}).`,
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
      if (repeatFrequency === "none" && deadlineAt && deadlineAt.getTime() > capMs) {
        setDialog({
          title: "Deadline Exceeds Parent Task",
          message: `Sub-task deadline cannot surpass "${oneTimeParentCeiling.parentTitle}" (${capLabel}).`,
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
    }
    const trimmedUrl = cancelUrl.trim();
    if (itemType === "kill_switch" && trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      setDialog({
        title: "Validation Error",
        message: "Enter a valid http:// or https:// cancellation URL.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }

    const parsedInterval = Number.parseInt(repeatIntervalText.trim(), 10);
    if (
      repeatFrequency !== "none" &&
      (Number.isNaN(parsedInterval) || parsedInterval < 1 || parsedInterval > 365)
    ) {
      setDialog({
        title: "Validation Error",
        message: "Repeat interval must be a number between 1 and 365.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }

    if (!isCreateMode) {
      setDialog({
        title: "Save Changes?",
        message: `Update "${trimmedTitle}" and reschedule any active reminders?`,
        tone: "primary",
        confirmLabel: "Save Changes",
        cancelLabel: "Cancel",
        onConfirm: () => void performSave(),
      });
      return;
    }

    void performSave();
  };

  const handleExportIcs = async () => {
    if (!itemId) {
      return;
    }
    try {
      await exportItemIcs(itemId);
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
  };

  const handleOpenCancelUrl = async () => {
    const trimmed = cancelUrl.trim();
    if (!trimmed) {
      setDialog({
        title: "No URL",
        message: "Add a cancellation URL first.",
        tone: "info",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    const normalized = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
    try {
      await Linking.openURL(normalized);
    } catch {
      setDialog({
        title: "Could Not Open URL",
        message: `Unable to open ${normalized}`,
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  };

  const handleDelete = () => {
    if (!itemId) {
      return;
    }
    setDialog({
      title: "Delete Item?",
      message: "Remove this item and its local screenshot permanently?",
      tone: "destructive",
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      onConfirm: () => {
        setDialog(null);
        void (async () => {
          try {
            await deleteItem(itemId);
            deleteLocalProof(itemId);
            await cancelItemNotification(itemId);
            allowLeaveRef.current = true;
            navigation.goBack();
          } catch (err) {
            setDialog({
              title: "Delete Failed",
              message: err instanceof Error ? err.message : "Could not delete item.",
              tone: "warning",
              confirmLabel: "OK",
              cancelLabel: null,
              onConfirm: () => setDialog(null),
            });
          }
        })();
      },
    });
  };

  const scheduleSummary = useMemo(() => {
    const parsedInt = Number.parseInt(repeatIntervalText.trim(), 10);
    const safeInt = Number.isNaN(parsedInt) ? 1 : Math.max(1, parsedInt);

    if (itemType === "event") {
      if (isCompleted) {
        return "Attended — saved in calendar & progress history.";
      }
      const eventPlan = computeEventReminderSchedule({
        item_type: "event",
        event_start: eventStart.toISOString(),
        is_all_day: isAllDay,
        is_completed: isCompleted,
        repeat_frequency: repeatFrequency,
        repeat_interval: safeInt,
        repeat_until: repeatUntil ? repeatUntil.toISOString() : null,
      });
      if (eventPlan.kind === "scheduled_3d") {
        return `3-day Event reminder scheduled for ${formatDateTime12h(eventPlan.triggerAt)}`;
      }
      if (eventPlan.kind === "soon") {
        return `Upcoming Event reminder scheduled for ${formatDateTime12h(eventPlan.triggerAt)}`;
      }
      return null;
    }

    if (itemType !== "kill_switch") {
      return null;
    }
    const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
    const plan = computeKillSwitchSchedule({
      item_type: "kill_switch",
      is_canceled: isCanceled,
      is_completed: isCompleted,
      charge_date: effectiveCharge.toISOString(),
      is_all_day: isAllDay,
      alert_lead_hours: alertLeadHours,
      repeat_frequency: repeatFrequency,
      repeat_interval: safeInt,
      repeat_until: repeatUntil ? repeatUntil.toISOString() : null,
    });
    const leadLabel = formatLeadTimeLabel(alertLeadHours);
    if (plan.kind === "none") {
      if (isCanceled) {
        return `Canceled — ${leadLabel} alert dismissed.`;
      }
      if (isCompleted) {
        return `Paid — ${leadLabel} alert dismissed.`;
      }
      return "No alert scheduled.";
    }
    if (plan.kind === "past_due") {
      return "Charge date is overdue — no alert scheduled.";
    }
    if (plan.kind === "urgent") {
      return `Urgent (<${leadLabel} left): reminder scheduled for ${formatDateTime12h(plan.triggerAt)}`;
    }
    return `Kill Switch alert (${leadLabel} before) scheduled for ${formatDateTime12h(plan.triggerAt)}`;
  }, [
    alertLeadHours,
    chargeDate,
    eventStart,
    isAllDay,
    isCanceled,
    isCompleted,
    itemType,
    repeatFrequency,
    repeatIntervalText,
    repeatUntil,
  ]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#E1DCC9" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 84}
      >
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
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
          placeholderTextColor="#9C8F7A"
        />

        {itemType !== "task" ? (
          <View style={styles.switchRow}>
            <Text style={styles.label}>All-Day / Date Only</Text>
            <Switch value={isAllDay} onValueChange={setIsAllDay} />
          </View>
        ) : null}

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
              placeholderTextColor="#9C8F7A"
            />

            <View style={styles.switchRow}>
              <Text style={styles.label}>Mark Attended (Happened)</Text>
              <Switch value={isCompleted} onValueChange={setIsCompleted} />
            </View>

            {scheduleSummary ? (
              <View style={styles.alertInfoBox}>
                <Text style={styles.alertInfoText}>{scheduleSummary}</Text>
              </View>
            ) : null}
          </>
        ) : itemType === "task" ? (
          <>
            <Text style={styles.label}>Timing</Text>
            <View style={styles.typeRow}>
              {(
                [
                  { key: "any_time", label: "Any Time" },
                  { key: "time_block", label: "Time Block" },
                  { key: "timer", label: "Focus Timer" },
                ] as const
              ).map((opt) => {
                const active = taskTimingMode === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    style={[styles.typeBtn, active && styles.typeBtnTaskActive]}
                    onPress={() => handleSelectTaskTiming(opt.key)}
                  >
                    <Text style={[styles.typeText, active && styles.typeTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>
              {repeatFrequency === "none" ? "Scheduled Date" : "Start Date"}
            </Text>
            <View style={styles.dateRow}>
              <Text style={styles.dateValue}>
                {formatCardDateTime(eventStart.toISOString(), taskTimingMode !== "time_block")}
              </Text>
              <View style={styles.dateBtns}>
                <Pressable
                  style={styles.smallBtn}
                  onPress={() => setActivePicker({ target: "event_start", mode: "date" })}
                >
                  <Text style={styles.smallBtnText}>Date</Text>
                </Pressable>
                {taskTimingMode === "time_block" ? (
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => setActivePicker({ target: "event_start", mode: "time" })}
                  >
                    <Text style={styles.smallBtnText}>Start</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {taskTimingMode === "time_block" ? (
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
                      <Text style={styles.smallBtnText}>End</Text>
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

            {taskTimingMode === "timer" ? (
              <>
                <Text style={styles.label}>Time Limit</Text>
                <View style={styles.repeatRow}>
                  {TIME_LIMIT_PRESETS.map((mins) => {
                    const active = timeLimitMinutes === mins && !customMinutesText;
                    return (
                      <Pressable
                        key={mins}
                        style={[styles.repeatPill, active && styles.repeatPillActive]}
                        onPress={() => {
                          setTimeLimitMinutes(mins);
                          setCustomMinutesText("");
                        }}
                      >
                        <Text
                          style={[styles.repeatPillText, active && styles.repeatPillTextActive]}
                        >
                          {mins}m
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.intervalRow}>
                  <Text style={styles.intervalLabel}>Custom:</Text>
                  <TextInput
                    style={styles.intervalInput}
                    value={customMinutesText}
                    onChangeText={(txt) => {
                      setCustomMinutesText(txt);
                      const mins = Number.parseInt(txt.trim(), 10);
                      if (!Number.isNaN(mins) && mins >= 1 && mins <= 1440) {
                        setTimeLimitMinutes(mins);
                      }
                    }}
                    placeholder="min"
                    placeholderTextColor="#9C8F7A"
                    keyboardType="number-pad"
                    maxLength={4}
                  />
                  <Text style={styles.intervalLabel}>min</Text>
                  {!isCreateMode && !isCompleted && timeLimitMinutes ? (
                    <Pressable style={styles.smallBtn} onPress={() => setTimerOpen(true)}>
                      <Text style={styles.smallBtnText}>Start ({timeLimitMinutes}m)</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}

            {repeatFrequency === "none" ? (
              <>
                <Text style={styles.label}>Deadline (Optional · One-Time)</Text>
                <View style={styles.dateRow}>
                  <Text style={styles.dateValue}>
                    {deadlineAt
                      ? formatCardDateTime(deadlineAt.toISOString(), false)
                      : "No hard deadline"}
                  </Text>
                  <View style={styles.dateBtns}>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => setActivePicker({ target: "deadline_at", mode: "date" })}
                    >
                      <Text style={styles.smallBtnText}>Date</Text>
                    </Pressable>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => setActivePicker({ target: "deadline_at", mode: "time" })}
                    >
                      <Text style={styles.smallBtnText}>Time</Text>
                    </Pressable>
                    {deadlineAt ? (
                      <Pressable style={styles.clearBtn} onPress={() => setDeadlineAt(null)}>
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

            {availableEvents.length > 0 || availableTasks.length > 0 ? (
              <>
                <Text style={styles.label}>Link to Parent Event or Task (Optional)</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.repeatRow}
                >
                  <Pressable
                    style={[
                      styles.repeatPill,
                      linkedEventId === null && linkedTaskId === null && styles.repeatPillActive,
                    ]}
                    onPress={() => {
                      setLinkedEventId(null);
                      setLinkedTaskId(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.repeatPillText,
                        linkedEventId === null &&
                          linkedTaskId === null &&
                          styles.repeatPillTextActive,
                      ]}
                    >
                      None
                    </Text>
                  </Pressable>
                  {availableEvents.map((ev) => {
                    const selected = linkedEventId === ev.id;
                    return (
                      <Pressable
                        key={`ev-${ev.id}`}
                        style={[styles.repeatPill, selected && styles.repeatPillActive]}
                        onPress={() => {
                          setLinkedEventId(ev.id);
                          setLinkedTaskId(null);
                        }}
                      >
                        <Text
                          style={[
                            styles.repeatPillText,
                            selected && styles.repeatPillTextActive,
                          ]}
                        >
                          Event: {ev.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {availableTasks.map((t) => {
                    const selected = linkedTaskId === t.id;
                    return (
                      <Pressable
                        key={`tk-${t.id}`}
                        style={[styles.repeatPill, selected && styles.repeatPillActive]}
                        onPress={() => {
                          setLinkedTaskId(t.id);
                          setLinkedEventId(null);
                          if (t.repeat_frequency === "none") {
                            const capIso = t.deadline_at ?? t.event_start;
                            if (capIso) {
                              const parsedCap = new Date(capIso);
                              if (!Number.isNaN(parsedCap.getTime())) {
                                const capDate =
                                  !t.deadline_at && t.is_all_day
                                    ? new Date(
                                        parsedCap.getFullYear(),
                                        parsedCap.getMonth(),
                                        parsedCap.getDate(),
                                        23,
                                        59,
                                        59,
                                        999,
                                      )
                                    : parsedCap;
                                if (eventStart.getTime() > capDate.getTime()) {
                                  const clampedStart = new Date(parsedCap.getTime());
                                  if (!t.deadline_at && t.is_all_day) {
                                    clampedStart.setHours(9, 0, 0, 0);
                                  }
                                  setEventStart(clampedStart);
                                }
                                if (eventEnd && eventEnd.getTime() > capDate.getTime()) {
                                  setEventEnd(null);
                                }
                                if (deadlineAt && deadlineAt.getTime() > capDate.getTime()) {
                                  setDeadlineAt(capDate);
                                }
                              }
                            }
                          }
                        }}
                      >
                        <Text
                          style={[
                            styles.repeatPillText,
                            selected && styles.repeatPillTextActive,
                          ]}
                        >
                          Task: {t.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                {oneTimeParentCeiling ? (
                  <Text style={styles.timingHint}>
                    Sub-task date is capped to parent task ({oneTimeParentCeiling.parentTitle}): on
                    or before{" "}
                    {formatCardDateTime(
                      oneTimeParentCeiling.maxDate.toISOString(),
                      oneTimeParentCeiling.isDateOnly,
                    )}
                    .
                  </Text>
                ) : null}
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
              placeholderTextColor="#9C8F7A"
              autoCapitalize="none"
              keyboardType="url"
            />

            <Text style={styles.label}>Alert Lead Time (Default: 48h before)</Text>
            <View style={styles.repeatRow}>
              {KILL_SWITCH_LEAD_PRESETS.map((preset) => {
                const active = alertLeadHours === preset.hours && !customLeadDaysText;
                return (
                  <Pressable
                    key={preset.hours}
                    style={[styles.repeatPill, active && styles.repeatPillActive]}
                    onPress={() => {
                      setAlertLeadHours(preset.hours);
                      setCustomLeadDaysText("");
                    }}
                  >
                    <Text
                      style={[styles.repeatPillText, active && styles.repeatPillTextActive]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.intervalRow}>
              <Text style={styles.intervalLabel}>Or custom days before:</Text>
              <TextInput
                style={styles.intervalInput}
                value={customLeadDaysText}
                onChangeText={(txt) => {
                  setCustomLeadDaysText(txt);
                  const days = Number.parseInt(txt.trim(), 10);
                  if (!Number.isNaN(days) && days >= 1 && days <= 90) {
                    setAlertLeadHours(days * 24);
                  }
                }}
                placeholder="e.g. 5"
                placeholderTextColor="#9C8F7A"
                keyboardType="number-pad"
                maxLength={2}
              />
              <Text style={styles.intervalLabel}>days</Text>
            </View>

            <View style={styles.switchRow}>
              <Text style={styles.label}>Mark Canceled</Text>
              <Switch value={isCanceled} onValueChange={setIsCanceled} />
            </View>

            {!isCanceled && repeatFrequency === "none" ? (
              <View style={styles.switchRow}>
                <Text style={styles.label}>Mark Paid</Text>
                <Switch value={isCompleted} onValueChange={setIsCompleted} />
              </View>
            ) : null}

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
          onFocus={() => {
            setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 140);
          }}
          placeholder="Optional notes"
          placeholderTextColor="#9C8F7A"
          multiline
        />

        <View style={styles.primaryActions}>
          <Pressable
            style={[styles.saveBtn, saving && styles.btnDisabled]}
            onPress={handleSave}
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
      </KeyboardAvoidingView>

      {activePicker ? (
        <DateTimePicker
          value={
            activePicker.target === "event_start"
              ? eventStart
              : activePicker.target === "event_end"
                ? (eventEnd ?? eventStart)
                : activePicker.target === "deadline_at"
                  ? (deadlineAt ?? eventStart)
                  : activePicker.target === "repeat_until"
                    ? (repeatUntil ?? eventStart)
                    : chargeDate
          }
          mode={activePicker.mode}
          is24Hour={false}
          maximumDate={
            oneTimeParentCeiling &&
            (activePicker.target === "event_start" ||
              activePicker.target === "event_end" ||
              activePicker.target === "deadline_at")
              ? oneTimeParentCeiling.maxDate
              : undefined
          }
          onChange={handlePickerChange}
        />
      ) : null}

      <ProofZoomModal
        visible={zoomVisible}
        source={proofSource}
        title={title || "Screenshot Proof"}
        onClose={() => setZoomVisible(false)}
      />

      <FocusTimerModal
        visible={timerOpen}
        task={
          item
            ? {
                ...item,
                title: title.trim() || item.title,
                time_limit_minutes: timeLimitMinutes,
              }
            : null
        }
        onCompleteTask={(finishedTask) => {
          setTimerOpen(false);
          setIsCompleted(true);
          if (itemId) {
            void updateItem(finishedTask.id, { is_completed: true }).then(() => {
              allowLeaveRef.current = true;
              navigation.goBack();
            });
          }
        }}
        onClose={() => setTimerOpen(false)}
      />

      <ConfirmModal
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message ?? ""}
        tone={dialog?.tone ?? "primary"}
        confirmLabel={dialog?.confirmLabel ?? "Confirm"}
        cancelLabel={dialog ? dialog.cancelLabel : "Cancel"}
        loading={saving}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={() => {
          if (!saving) {
            setDialog(null);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#000000",
  },
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#000000",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  proofBanner: {
    height: 150,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    marginBottom: 16,
  },
  proofImage: {
    width: "100%",
    height: "100%",
    opacity: 0.85,
  },
  proofPlaceholder: {
    flex: 1,
    backgroundColor: "#120B06",
  },
  proofOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0, 0, 0, 0.78)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  proofOverlayText: {
    color: "#F5F2E8",
    fontSize: 12,
    fontWeight: "600",
  },
  providerTag: {
    color: "#E1DCC9",
    fontSize: 11,
    fontWeight: "600",
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#E1DCC9",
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
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    alignItems: "center",
  },
  typeBtnEventActive: {
    backgroundColor: "#412D15",
    borderColor: "#E1DCC9",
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
    color: "#E1DCC9",
  },
  typeTextActive: {
    color: "#FFFFFF",
  },
  input: {
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#F5F2E8",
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
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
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
    color: "#F5F2E8",
    fontWeight: "500",
  },
  dateBtns: {
    flexDirection: "row",
    gap: 6,
  },
  smallBtn: {
    backgroundColor: "#120B06",
    borderWidth: 1,
    borderColor: "#412D15",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#F5F2E8",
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
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
  },
  repeatPillActive: {
    backgroundColor: "#412D15",
    borderColor: "#E1DCC9",
  },
  repeatPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#E1DCC9",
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
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  intervalLabel: {
    fontSize: 14,
    color: "#E1DCC9",
    fontWeight: "600",
  },
  intervalInput: {
    minWidth: 48,
    textAlign: "center",
    backgroundColor: "#120B06",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: "700",
    color: "#F5F2E8",
  },
  alertInfoBox: {
    backgroundColor: "#120B06",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  alertInfoText: {
    fontSize: 12,
    color: "#E1DCC9",
    fontWeight: "500",
  },
  primaryActions: {
    marginTop: 22,
    gap: 10,
  },
  saveBtn: {
    backgroundColor: "#412D15",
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
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#E1DCC9",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  icsBtnText: {
    color: "#F5F2E8",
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
  timingHint: {
    color: "#E1DCC9",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
});
