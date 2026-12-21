import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Image, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import {
  computeKillSwitchSchedule,
  formatLeadTimeLabel,
} from "../services/notificationLogic";
import { COLORS } from "../theme/colors";
import type { ItemResponse } from "../types/api";
import { formatRepeatLabel, isItemOverdue } from "../utils/calendarUtils";
import type { ProofImageSource } from "./ProofZoomModal";

interface ItemCardProps {
  item: ItemResponse;
  imageSource: ProofImageSource | null;
  showCategoryLabel?: boolean;
  compact?: boolean;
  noBottomMargin?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onPressCard: () => void;
  onLongPress?: () => void;
  onPressThumb: () => void;
  onStartTimer?: () => void;
  onExportIcs: () => void;
  onOpenCancelUrl: () => void;
  onToggleCanceled: (nextValue: boolean) => void;
  onToggleCompleted: (nextValue: boolean) => void;
  onMarkPaid?: () => void;
}

function formatCompactPill(
  startIso: string | null,
  endIso: string | null,
  isAllDay: boolean,
): string {
  if (!startIso) {
    return "No date";
  }
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) {
    return "Invalid";
  }
  if (isAllDay) {
    return start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  const startStr = start.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  if (endIso) {
    const end = new Date(endIso);
    if (!Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
      const endStr = end.toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
      return `${startStr} – ${endStr}`;
    }
  }
  return startStr;
}

function formatSubDate(iso: string | null): string {
  if (!iso) {
    return "";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function ItemCardComponent({
  item,
  imageSource,
  showCategoryLabel = false,
  compact = false,
  noBottomMargin = false,
  selectionMode = false,
  selected = false,
  onPressCard,
  onLongPress,
  onPressThumb,
  onStartTimer,
  onExportIcs,
  onOpenCancelUrl,
  onToggleCanceled,
  onToggleCompleted,
  onMarkPaid,
}: ItemCardProps): React.JSX.Element {
  const isEvent = item.item_type === "event";
  const isTask = item.item_type === "task";
  const isKillSwitch = item.item_type === "kill_switch";
  const overdue = isItemOverdue(item);
  const repeatLabel = formatRepeatLabel(item.repeat_frequency, item.repeat_interval);
  const schedule = isKillSwitch ? computeKillSwitchSchedule(item) : null;
  const struck =
    (isKillSwitch && (item.is_canceled || item.is_completed)) ||
    ((isTask || isEvent) && item.is_completed);

  const primaryIso = isKillSwitch ? item.charge_date : item.event_start;
  const endIso = isKillSwitch ? null : item.event_end;
  const pillText = formatCompactPill(primaryIso, endIso, item.is_all_day);
  const subtitleParts: string[] = [];
  if (isEvent && item.venue) {
    subtitleParts.push(item.venue);
  }
  const dateLabel = formatSubDate(primaryIso);
  if (dateLabel) {
    subtitleParts.push(dateLabel);
  }
  if (repeatLabel) {
    subtitleParts.push(repeatLabel);
  }

  const deadlineInfo = (() => {
    if (!isTask || !item.deadline_at || item.is_completed) {
      return null;
    }
    const d = new Date(item.deadline_at);
    if (Number.isNaN(d.getTime())) {
      return null;
    }
    const msLeft = d.getTime() - Date.now();
    const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return { label, urgent: msLeft <= 24 * 60 * 60 * 1000 };
  })();

  const categoryIcon: keyof typeof Ionicons.glyphMap = isEvent
    ? "calendar"
    : isTask
      ? "checkbox"
      : "flash";
  const categoryColor = isEvent
    ? COLORS.eventBlue
    : isTask
      ? COLORS.taskPurple
      : COLORS.killSwitchRed;

  return (
    <Pressable
      style={[
        styles.card,
        compact && styles.cardCompact,
        noBottomMargin && styles.noBottomMargin,
        selectionMode && selected && styles.cardSelected,
      ]}
      onPress={onPressCard}
      onLongPress={onLongPress}
      delayLongPress={260}
    >
      <View style={styles.mainRow}>
        {selectionMode ? (
          <View style={styles.selectBoxWrap}>
            <Ionicons
              name={selected ? "checkbox" : "square-outline"}
              size={22}
              color={selected ? COLORS.accent : COLORS.textMuted}
            />
          </View>
        ) : null}

        <Pressable
          onPress={selectionMode ? onPressCard : onPressThumb}
          style={[styles.avatarWrap, compact && styles.avatarWrapCompact]}
        >
          {imageSource ? (
            <Image
              source={imageSource}
              style={[styles.avatar, compact && styles.avatarCompact]}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.iconAvatar, compact && styles.avatarCompact]}>
              <Ionicons name={categoryIcon} size={compact ? 17 : 20} color={categoryColor} />
            </View>
          )}
        </Pressable>

        <View style={styles.centerCol}>
          <Text style={[styles.title, struck && styles.strikeTitle]} numberOfLines={1}>
            {item.title}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitleParts.join(" · ") || "Tap to view details"}
          </Text>
          <View style={styles.chipRow}>
            {showCategoryLabel ? (
              <View style={styles.categoryTag}>
                <Text style={[styles.categoryTagText, { color: categoryColor }]}>
                  {isEvent ? "Event" : isTask ? "Task" : "Kill Switch"}
                </Text>
              </View>
            ) : null}
            {overdue ? (
              <View style={styles.overdueChip}>
                <Text style={styles.overdueChipText}>Overdue</Text>
              </View>
            ) : null}
            {isTask && item.is_completed ? (
              <View style={styles.doneChip}>
                <Text style={styles.doneChipText}>Done</Text>
              </View>
            ) : null}
            {isEvent && item.is_completed ? (
              <View style={styles.doneChip}>
                <Text style={styles.doneChipText}>Attended</Text>
              </View>
            ) : null}
            {deadlineInfo ? (
              <View style={deadlineInfo.urgent ? styles.overdueChip : styles.deadlineChip}>
                <Text style={deadlineInfo.urgent ? styles.overdueChipText : styles.deadlineChipText}>
                  Due {deadlineInfo.label}
                </Text>
              </View>
            ) : null}
            {isTask && !item.is_completed && item.time_limit_minutes && !selectionMode ? (
              <Pressable
                style={styles.timerChip}
                onPress={onStartTimer ?? onPressCard}
                hitSlop={6}
              >
                <Ionicons name="play" size={9} color={COLORS.bg} />
                <Text style={styles.timerChipText}>{item.time_limit_minutes}m</Text>
              </Pressable>
            ) : null}
            {isKillSwitch && item.is_canceled ? (
              <View style={styles.canceledChip}>
                <Text style={styles.canceledChipText}>Canceled</Text>
              </View>
            ) : null}
            {isKillSwitch && !item.is_canceled && item.is_completed ? (
              <View style={styles.doneChip}>
                <Text style={styles.doneChipText}>Paid</Text>
              </View>
            ) : null}
            {isKillSwitch && !item.is_canceled && !item.is_completed && schedule?.kind === "urgent" ? (
              <View style={styles.overdueChip}>
                <Text style={styles.overdueChipText}>
                  Urgent &lt;{formatLeadTimeLabel(schedule.leadHours)}
                </Text>
              </View>
            ) : null}
            {isKillSwitch && !item.is_canceled && !item.is_completed && schedule?.kind === "scheduled_48h" ? (
              <View style={styles.doneChip}>
                <Text style={styles.doneChipText}>
                  {formatLeadTimeLabel(schedule.leadHours)} Alert
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.timePill, overdue && styles.timePillOverdue]}>
          <Text style={styles.timePillText}>{pillText}</Text>
        </View>
      </View>

      {!compact && !selectionMode ? (
        <View style={styles.actionStrip}>
          {isEvent ? (
            <View style={styles.killFooter}>
              <Pressable style={styles.icsBtn} onPress={onExportIcs}>
                <Ionicons name="share-outline" size={14} color={COLORS.white} />
                <Text style={styles.icsBtnText}>Export .ics</Text>
              </Pressable>
              {onToggleCompleted ? (
                <View style={styles.switchWrap}>
                  <Text style={styles.footerHint}>
                    {item.is_completed ? "Attended" : "Happened"}
                  </Text>
                  <Switch value={item.is_completed} onValueChange={onToggleCompleted} />
                </View>
              ) : null}
            </View>
          ) : isTask ? (
            <View style={styles.taskFooter}>
              <Text style={styles.footerHint}>
                {item.is_completed ? "Completed" : "Mark complete"}
              </Text>
              <Switch value={item.is_completed} onValueChange={onToggleCompleted} />
            </View>
          ) : (
            <View style={styles.killFooterWrap}>
              <View style={styles.killBtnRow}>
                {item.cancel_url ? (
                  <Pressable style={styles.cancelPageBtn} onPress={onOpenCancelUrl}>
                    <Ionicons name="open-outline" size={14} color={COLORS.white} />
                    <Text style={styles.icsBtnText}>Cancel Page</Text>
                  </Pressable>
                ) : null}
                {!item.is_canceled && onMarkPaid ? (
                  <Pressable
                    style={[
                      styles.markPaidBtn,
                      item.is_completed && styles.markPaidBtnDone,
                    ]}
                    onPress={onMarkPaid}
                  >
                    <Ionicons
                      name={item.is_completed ? "arrow-undo" : "checkmark-circle-outline"}
                      size={14}
                      color={item.is_completed ? COLORS.accent : COLORS.white}
                    />
                    <Text
                      style={[
                        styles.icsBtnText,
                        item.is_completed && styles.markPaidTextDone,
                      ]}
                    >
                      {item.is_completed
                        ? "Undo Paid"
                        : item.repeat_frequency !== "none"
                          ? "Paid (Next Cycle)"
                          : "Mark Paid"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.switchWrap}>
                <Text style={styles.footerHint}>Canceled</Text>
                <Switch value={item.is_canceled} onValueChange={onToggleCanceled} />
              </View>
            </View>
          )}
        </View>
      ) : null}
    </Pressable>
  );
}

export const ItemCard = React.memo(ItemCardComponent);

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardCompact: {
    borderRadius: 16,
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  noBottomMargin: {
    marginBottom: 0,
  },
  cardSelected: {
    borderColor: COLORS.accent,
    backgroundColor: "#1F4B4B",
  },
  selectBoxWrap: {
    paddingRight: 2,
  },
  mainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    overflow: "hidden",
  },
  avatarWrapCompact: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  avatar: {
    width: 46,
    height: 46,
    backgroundColor: COLORS.surfaceDeep,
  },
  avatarCompact: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  iconAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.surfaceDeep,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  centerCol: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  strikeTitle: {
    textDecorationLine: "line-through",
    color: COLORS.textMuted,
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 5,
  },
  categoryTag: {
    backgroundColor: COLORS.surfaceDeep,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  categoryTagText: {
    fontSize: 10,
    fontWeight: "800",
  },
  overdueChip: {
    backgroundColor: "#452A0A",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  overdueChipText: {
    color: "#FCD34D",
    fontSize: 10,
    fontWeight: "700",
  },
  doneChip: {
    backgroundColor: "#123D28",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  doneChipText: {
    color: "#86EFAC",
    fontSize: 10,
    fontWeight: "700",
  },
  deadlineChip: {
    backgroundColor: "#143442",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  deadlineChipText: {
    color: "#7DD3FC",
    fontSize: 10,
    fontWeight: "700",
  },
  timerChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  timerChipText: {
    color: COLORS.bg,
    fontSize: 10,
    fontWeight: "800",
  },
  canceledChip: {
    backgroundColor: "#1E2F32",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  canceledChipText: {
    color: "#94A3B8",
    fontSize: 10,
    fontWeight: "700",
  },
  timePill: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  timePillOverdue: {
    borderColor: COLORS.overdueAmber,
  },
  timePillText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  actionStrip: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#3A2817",
  },
  icsBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  cancelPageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#E11D48",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  icsBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
  taskFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  killFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  killFooterWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  killBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  markPaidBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#15803D",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  markPaidBtnDone: {
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  markPaidTextDone: {
    color: COLORS.accent,
  },
  switchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  footerHint: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: "600",
  },
});
