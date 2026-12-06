import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ConfirmModal } from "./ConfirmModal";
import { COLORS } from "../theme/colors";
import type {
  ExtractedItemPreview,
  ItemCreateRequest,
  ItemType,
  RepeatFrequency,
} from "../types/api";
import { formatCardDateTime } from "../utils/dateUtils";

interface DraftItem extends ExtractedItemPreview {
  selected: boolean;
}

interface BatchReviewModalProps {
  visible: boolean;
  items: ExtractedItemPreview[];
  providerUsed: string;
  timezone: string;
  saving: boolean;
  onCancel: () => void;
  onSaveSelected: (payloads: ItemCreateRequest[]) => void;
}

const TYPE_CYCLE: ItemType[] = ["task", "event", "kill_switch"];
const REPEAT_CYCLE: RepeatFrequency[] = ["none", "daily", "weekly", "monthly"];

function nextType(current: ItemType): ItemType {
  const idx = TYPE_CYCLE.indexOf(current);
  return TYPE_CYCLE[(idx + 1) % TYPE_CYCLE.length];
}

function nextRepeat(current: RepeatFrequency): RepeatFrequency {
  const idx = REPEAT_CYCLE.indexOf(current);
  if (idx === -1) {
    return "none";
  }
  return REPEAT_CYCLE[(idx + 1) % REPEAT_CYCLE.length];
}

function typeLabel(t: ItemType): string {
  if (t === "event") {
    return "Event";
  }
  if (t === "task") {
    return "Task";
  }
  return "Kill Switch";
}

function typeColor(t: ItemType): string {
  if (t === "event") {
    return COLORS.eventBlue;
  }
  if (t === "task") {
    return COLORS.taskPurple;
  }
  return COLORS.killSwitchRed;
}

function repeatLabel(freq: RepeatFrequency): string {
  if (freq === "none") {
    return "One-Time";
  }
  return freq.charAt(0).toUpperCase() + freq.slice(1);
}

export function BatchReviewModal({
  visible,
  items,
  providerUsed,
  timezone,
  saving,
  onCancel,
  onSaveSelected,
}: BatchReviewModalProps): React.JSX.Element {
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState<boolean>(false);

  useEffect(() => {
    if (visible) {
      setDrafts(items.map((item) => ({ ...item, selected: true })));
      setConfirmDiscardOpen(false);
    }
  }, [items, visible]);

  const handleRequestCancel = () => {
    if (saving) {
      return;
    }
    if (drafts.length > 0) {
      setConfirmDiscardOpen(true);
      return;
    }
    onCancel();
  };

  const selectedCount = drafts.filter((d) => d.selected && d.title.trim().length > 0).length;
  const allSelected = drafts.length > 0 && drafts.every((d) => d.selected);

  const toggleAll = () => {
    const nextVal = !allSelected;
    setDrafts((prev) => prev.map((d) => ({ ...d, selected: nextVal })));
  };

  const updateDraft = (index: number, patch: Partial<DraftItem>) => {
    setDrafts((prev) =>
      prev.map((d, idx) => (idx === index ? { ...d, ...patch } : d)),
    );
  };

  const handleCycleType = (index: number) => {
    const current = drafts[index];
    if (!current) {
      return;
    }
    const next = nextType(current.item_type);
    const fallbackIso =
      current.event_start ?? current.charge_date ?? new Date().toISOString();
    updateDraft(index, {
      item_type: next,
      event_start: next === "kill_switch" ? null : current.event_start ?? fallbackIso,
      charge_date: next === "kill_switch" ? current.charge_date ?? fallbackIso : null,
    });
  };

  const handleSave = () => {
    const payloads: ItemCreateRequest[] = [];
    const fallbackIso = new Date().toISOString();
    for (const draft of drafts) {
      const cleanedTitle = draft.title.trim();
      if (!draft.selected || !cleanedTitle) {
        continue;
      }
      const isKill = draft.item_type === "kill_switch";
      payloads.push({
        item_type: draft.item_type,
        title: cleanedTitle,
        timezone,
        is_all_day: draft.is_all_day,
        event_start: isKill ? null : draft.event_start ?? draft.charge_date ?? fallbackIso,
        event_end: isKill ? null : draft.event_end,
        venue: draft.item_type === "event" ? draft.venue : null,
        notes: draft.notes,
        charge_date: isKill ? draft.charge_date ?? draft.event_start ?? fallbackIso : null,
        cancel_url: isKill ? draft.cancel_url : null,
        repeat_frequency: draft.repeat_frequency,
        repeat_interval: draft.repeat_frequency === "none" ? 1 : draft.repeat_interval,
        repeat_until: draft.repeat_frequency === "none" ? null : draft.repeat_until,
      });
    }
    if (payloads.length > 0) {
      onSaveSelected(payloads);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleRequestCancel}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>Found {drafts.length} Items</Text>
              <Text style={styles.subtitle}>
                Extracted via {providerUsed} · tap chips to tweak
              </Text>
            </View>
            <Pressable style={styles.selectAllBtn} onPress={toggleAll}>
              <Text style={styles.selectAllText}>
                {allSelected ? "Uncheck All" : "Select All"}
              </Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
          >
            {drafts.map((draft, idx) => {
              const primaryIso =
                draft.item_type === "kill_switch" ? draft.charge_date : draft.event_start;
              return (
                <View
                  key={`${idx}-${draft.item_type}`}
                  style={[styles.rowCard, !draft.selected && styles.rowCardMuted]}
                >
                  <Pressable
                    style={styles.checkWrap}
                    onPress={() => updateDraft(idx, { selected: !draft.selected })}
                    hitSlop={8}
                  >
                    <Ionicons
                      name={draft.selected ? "checkbox" : "square-outline"}
                      size={22}
                      color={draft.selected ? COLORS.accent : COLORS.textMuted}
                    />
                  </Pressable>

                  <View style={styles.rowBody}>
                    <TextInput
                      style={styles.titleInput}
                      value={draft.title}
                      onChangeText={(text) => updateDraft(idx, { title: text })}
                      placeholder="Item title"
                      placeholderTextColor={COLORS.textMuted}
                    />
                    <View style={styles.metaRow}>
                      <Pressable
                        style={styles.metaChip}
                        onPress={() => handleCycleType(idx)}
                      >
                        <View
                          style={[
                            styles.metaDot,
                            { backgroundColor: typeColor(draft.item_type) },
                          ]}
                        />
                        <Text style={styles.metaChipText}>{typeLabel(draft.item_type)}</Text>
                      </Pressable>

                      <Pressable
                        style={styles.metaChip}
                        onPress={() =>
                          updateDraft(idx, {
                            repeat_frequency: nextRepeat(draft.repeat_frequency),
                          })
                        }
                      >
                        <Ionicons name="repeat" size={11} color={COLORS.accent} />
                        <Text style={styles.metaChipText}>
                          {repeatLabel(draft.repeat_frequency)}
                        </Text>
                      </Pressable>

                      {primaryIso ? (
                        <Text style={styles.dateText} numberOfLines={1}>
                          {formatCardDateTime(primaryIso, draft.is_all_day)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.footerRow}>
            <Pressable style={styles.cancelBtn} onPress={handleRequestCancel} disabled={saving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                styles.saveBtn,
                (selectedCount === 0 || saving) && styles.saveBtnDisabled,
              ]}
              onPress={handleSave}
              disabled={selectedCount === 0 || saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Text style={styles.saveText}>Save Selected ({selectedCount})</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={confirmDiscardOpen}
        title="Discard Extracted Items?"
        message="You have unsaved items ready to add. Discard them and go back?"
        tone="warning"
        confirmLabel="Discard"
        cancelLabel="Keep Reviewing"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onCancel();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(4, 13, 18, 0.82)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    maxHeight: "86%",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
    alignSelf: "center",
    marginBottom: 10,
    opacity: 0.6,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: "800",
  },
  subtitle: {
    color: COLORS.accent,
    fontSize: 12,
    marginTop: 2,
  },
  selectAllBtn: {
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  selectAllText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  list: {
    maxHeight: 420,
  },
  listContent: {
    gap: 8,
    paddingBottom: 8,
  },
  rowCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 10,
  },
  rowCardMuted: {
    opacity: 0.5,
  },
  checkWrap: {
    paddingTop: 3,
  },
  rowBody: {
    flex: 1,
    gap: 6,
  },
  titleInput: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    padding: 0,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  metaDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  metaChipText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "700",
  },
  dateText: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  footerRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#224B4B",
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  saveBtn: {
    flex: 2,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnDisabled: {
    opacity: 0.5,
  },
  saveText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
  },
});
