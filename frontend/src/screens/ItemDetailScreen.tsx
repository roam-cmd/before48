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
  buildProofImageSource,
  deleteItem,
  getItem,
  updateItem,
} from "../api/client";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import { computeKillSwitchSchedule } from "../services/notificationLogic";
import {
  cancelItemNotification,
  syncItemNotification,
} from "../services/notificationService";
import type { ItemResponse, ItemType, ItemUpdateRequest } from "../types/api";
import {
  formatCardDateTime,
  formatLocalIsoWithOffset,
  isValidHttpUrl,
  normalizeDateOnlyRenewal,
} from "../utils/dateUtils";

type Props = NativeStackScreenProps<RootStackParamList, "ItemDetail">;
type PickerTarget = "event_start" | "event_end" | "charge_date";
type PickerMode = "date" | "time";

export function ItemDetailScreen({ route, navigation }: Props): React.JSX.Element {
  const { itemId, initialItem } = route.params;

  const [loading, setLoading] = useState<boolean>(!initialItem);
  const [saving, setSaving] = useState<boolean>(false);
  const [item, setItem] = useState<ItemResponse | null>(initialItem ?? null);
  const [proofSource, setProofSource] = useState<ProofImageSource | null>(null);
  const [zoomVisible, setZoomVisible] = useState<boolean>(false);

  const [itemType, setItemType] = useState<ItemType>(initialItem?.item_type ?? "event");
  const [title, setTitle] = useState<string>(initialItem?.title ?? "");
  const [isAllDay, setIsAllDay] = useState<boolean>(initialItem?.is_all_day ?? false);
  const [eventStart, setEventStart] = useState<Date>(
    initialItem?.event_start ? new Date(initialItem.event_start) : new Date(),
  );
  const [eventEnd, setEventEnd] = useState<Date | null>(
    initialItem?.event_end ? new Date(initialItem.event_end) : null,
  );
  const [venue, setVenue] = useState<string>(initialItem?.venue ?? "");
  const [notes, setNotes] = useState<string>(initialItem?.notes ?? "");
  const [chargeDate, setChargeDate] = useState<Date>(
    initialItem?.charge_date ? new Date(initialItem.charge_date) : new Date(),
  );
  const [cancelUrl, setCancelUrl] = useState<string>(initialItem?.cancel_url ?? "");
  const [isCanceled, setIsCanceled] = useState<boolean>(initialItem?.is_canceled ?? false);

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
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const fetched = initialItem ?? (await getItem(itemId));
        if (!active) {
          return;
        }
        hydrateForm(fetched);
        const src = await buildProofImageSource(fetched.image_url);
        if (active) {
          setProofSource(src);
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
  }, [hydrateForm, initialItem, itemId, navigation]);

  const handleSwitchType = (nextType: ItemType) => {
    if (nextType === itemType) {
      return;
    }
    if (nextType === "kill_switch") {
      setChargeDate(isAllDay ? normalizeDateOnlyRenewal(eventStart) : eventStart);
    } else {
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
    if (itemType === "event" && eventEnd && eventEnd.getTime() < eventStart.getTime()) {
      Alert.alert("Validation Error", "Event end time cannot precede start time.");
      return;
    }
    const trimmedUrl = cancelUrl.trim();
    if (itemType === "kill_switch" && trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      Alert.alert("Validation Error", "Enter a valid http:// or https:// cancellation URL.");
      return;
    }

    setSaving(true);
    try {
      const payload: ItemUpdateRequest = {
        item_type: itemType,
        title: trimmedTitle,
        is_all_day: isAllDay,
        notes: notes.trim() ? notes.trim() : null,
      };

      if (itemType === "event") {
        payload.event_start = formatLocalIsoWithOffset(eventStart);
        payload.event_end = eventEnd ? formatLocalIsoWithOffset(eventEnd) : null;
        payload.venue = venue.trim() ? venue.trim() : null;
      } else {
        const effectiveCharge = isAllDay ? normalizeDateOnlyRenewal(chargeDate) : chargeDate;
        payload.charge_date = formatLocalIsoWithOffset(effectiveCharge);
        payload.cancel_url = trimmedUrl || null;
        payload.is_canceled = isCanceled;
      }

      const updated = await updateItem(itemId, payload);
      hydrateForm(updated);
      const alertResult = await syncItemNotification(updated);
      const alertMsg =
        updated.item_type === "kill_switch" && alertResult === "permission_denied"
          ? "Changes saved, but notification permission is disabled."
          : "Changes saved.";
      Alert.alert("Saved", alertMsg);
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
    Alert.alert("Delete Item", "Remove this item and its retained screenshot?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await deleteItem(itemId);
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
    const plan = computeKillSwitchSchedule({
      item_type: "kill_switch",
      is_canceled: isCanceled,
      charge_date: effectiveCharge.toISOString(),
      is_all_day: isAllDay,
    });
    if (plan.kind === "none") {
      return isCanceled ? "Canceled — 48h alert dismissed." : "No alert scheduled.";
    }
    if (plan.kind === "past_due") {
      return "Charge date is in the past — no alert scheduled.";
    }
    if (plan.kind === "urgent") {
      return `Urgent (<48h left): reminder scheduled for ${plan.triggerAt.toLocaleString()}`;
    }
    return `48h Kill Switch alert scheduled for ${plan.triggerAt.toLocaleString()}`;
  }, [chargeDate, isAllDay, isCanceled, itemType]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#2563EB" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Pressable style={styles.proofBanner} onPress={() => setZoomVisible(true)}>
          {proofSource ? (
            <Image source={proofSource} style={styles.proofImage} resizeMode="cover" />
          ) : (
            <View style={styles.proofPlaceholder} />
          )}
          <View style={styles.proofOverlay}>
            <Text style={styles.proofOverlayText}>Tap to zoom screenshot proof</Text>
            {item?.provider_used ? (
              <Text style={styles.providerTag}>Extracted via {item.provider_used}</Text>
            ) : null}
          </View>
        </Pressable>

        <Text style={styles.label}>Flow Type</Text>
        <View style={styles.typeRow}>
          <Pressable
            style={[styles.typeBtn, itemType === "event" && styles.typeBtnEventActive]}
            onPress={() => handleSwitchType("event")}
          >
            <Text style={[styles.typeText, itemType === "event" && styles.typeTextActive]}>
              Event (.ics)
            </Text>
          </Pressable>
          <Pressable
            style={[styles.typeBtn, itemType === "kill_switch" && styles.typeBtnKillActive]}
            onPress={() => handleSwitchType("kill_switch")}
          >
            <Text
              style={[styles.typeText, itemType === "kill_switch" && styles.typeTextActive]}
            >
              Kill Switch (48h)
            </Text>
          </Pressable>
        </View>

        <Text style={styles.label}>
          {itemType === "event" ? "Event Title" : "Service / Subscription"}
        </Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Title"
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
            />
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

        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional notes"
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
              <Text style={styles.saveBtnText}>Save Changes</Text>
            )}
          </Pressable>

          {itemType === "event" ? (
            <Pressable style={styles.icsBtn} onPress={() => void handleExportIcs()}>
              <Text style={styles.icsBtnText}>Export .ics</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.cancelBtn} onPress={() => void handleOpenCancelUrl()}>
              <Text style={styles.cancelBtnText}>Open Cancel Page</Text>
            </Pressable>
          )}

          <Pressable style={styles.deleteBtn} onPress={handleDelete}>
            <Text style={styles.deleteBtnText}>Delete Item</Text>
          </Pressable>
        </View>
      </ScrollView>

      {activePicker ? (
        <DateTimePicker
          value={
            activePicker.target === "event_start"
              ? eventStart
              : activePicker.target === "event_end"
                ? (eventEnd ?? eventStart)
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
    backgroundColor: "#F8FAFC",
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  proofBanner: {
    height: 150,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#0F172A",
    marginBottom: 16,
  },
  proofImage: {
    width: "100%",
    height: "100%",
    opacity: 0.85,
  },
  proofPlaceholder: {
    flex: 1,
    backgroundColor: "#334155",
  },
  proofOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  proofOverlayText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  providerTag: {
    color: "#93C5FD",
    fontSize: 11,
    fontWeight: "600",
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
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
    backgroundColor: "#E2E8F0",
    alignItems: "center",
  },
  typeBtnEventActive: {
    backgroundColor: "#2563EB",
  },
  typeBtnKillActive: {
    backgroundColor: "#E11D48",
  },
  typeText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  typeTextActive: {
    color: "#FFFFFF",
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#0F172A",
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
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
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
    color: "#0F172A",
    fontWeight: "500",
  },
  dateBtns: {
    flexDirection: "row",
    gap: 6,
  },
  smallBtn: {
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  clearBtn: {
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#B91C1C",
  },
  alertInfoBox: {
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  alertInfoText: {
    fontSize: 12,
    color: "#334155",
    fontWeight: "500",
  },
  primaryActions: {
    marginTop: 22,
    gap: 10,
  },
  saveBtn: {
    backgroundColor: "#0F172A",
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
    backgroundColor: "#2563EB",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  icsBtnText: {
    color: "#FFFFFF",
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
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  deleteBtnText: {
    color: "#B91C1C",
    fontSize: 14,
    fontWeight: "700",
  },
});
