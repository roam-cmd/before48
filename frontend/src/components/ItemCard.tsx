import React from "react";
import { Image, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { computeKillSwitchSchedule } from "../services/notificationLogic";
import type { ItemResponse } from "../types/api";
import { formatCardDateTime } from "../utils/dateUtils";
import type { ProofImageSource } from "./ProofZoomModal";

interface ItemCardProps {
  item: ItemResponse;
  imageSource: ProofImageSource | null;
  onPressCard: () => void;
  onPressThumb: () => void;
  onExportIcs: () => void;
  onOpenCancelUrl: () => void;
  onToggleCanceled: (nextValue: boolean) => void;
}

export function ItemCard({
  item,
  imageSource,
  onPressCard,
  onPressThumb,
  onExportIcs,
  onOpenCancelUrl,
  onToggleCanceled,
}: ItemCardProps): React.JSX.Element {
  const isEvent = item.item_type === "event";
  const schedule = isEvent ? null : computeKillSwitchSchedule(item);

  return (
    <Pressable style={styles.card} onPress={onPressCard}>
      <View style={styles.topRow}>
        <Pressable onPress={onPressThumb} style={styles.thumbWrap}>
          {imageSource ? (
            <Image source={imageSource} style={styles.thumb} resizeMode="cover" />
          ) : (
            <View style={styles.thumbPlaceholder} />
          )}
        </Pressable>

        <View style={styles.meta}>
          <View style={styles.badgeRow}>
            <View style={[styles.badge, isEvent ? styles.eventBadge : styles.killBadge]}>
              <Text style={[styles.badgeText, isEvent ? styles.eventBadgeText : styles.killBadgeText]}>
                {isEvent ? "Event" : "Kill Switch"}
              </Text>
            </View>

            {!isEvent && item.is_canceled ? (
              <View style={styles.canceledBadge}>
                <Text style={styles.canceledBadgeText}>Canceled</Text>
              </View>
            ) : null}

            {!isEvent && !item.is_canceled && schedule?.kind === "urgent" ? (
              <View style={styles.urgentBadge}>
                <Text style={styles.urgentBadgeText}>Urgent (&lt;48h)</Text>
              </View>
            ) : null}

            {!isEvent && !item.is_canceled && schedule?.kind === "scheduled_48h" ? (
              <View style={styles.alertBadge}>
                <Text style={styles.alertBadgeText}>48h Alert Set</Text>
              </View>
            ) : null}

            {!isEvent && !item.is_canceled && schedule?.kind === "past_due" ? (
              <View style={styles.pastBadge}>
                <Text style={styles.pastBadgeText}>Past Due</Text>
              </View>
            ) : null}
          </View>

          <Text style={[styles.title, item.is_canceled && styles.strikeTitle]} numberOfLines={2}>
            {item.title}
          </Text>

          <Text style={styles.dateText}>
            {isEvent
              ? formatCardDateTime(item.event_start, item.is_all_day)
              : `Charge: ${formatCardDateTime(item.charge_date, item.is_all_day)}`}
          </Text>

          {isEvent && item.venue ? (
            <Text style={styles.subText} numberOfLines={1}>
              {item.venue}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.actionRow}>
        {isEvent ? (
          <Pressable style={styles.icsButton} onPress={onExportIcs}>
            <Text style={styles.icsButtonText}>Export .ics</Text>
          </Pressable>
        ) : (
          <>
            {item.cancel_url ? (
              <Pressable style={styles.cancelPageButton} onPress={onOpenCancelUrl}>
                <Text style={styles.cancelPageText}>Open Cancel Page</Text>
              </Pressable>
            ) : (
              <Text style={styles.noUrlText}>Tap card to add cancel URL</Text>
            )}
            <View style={styles.switchWrap}>
              <Text style={styles.switchLabel}>Canceled</Text>
              <Switch value={item.is_canceled} onValueChange={onToggleCanceled} />
            </View>
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    elevation: 1,
  },
  topRow: {
    flexDirection: "row",
    gap: 12,
  },
  thumbWrap: {
    borderRadius: 10,
    overflow: "hidden",
  },
  thumb: {
    width: 68,
    height: 92,
    backgroundColor: "#E2E8F0",
  },
  thumbPlaceholder: {
    width: 68,
    height: 92,
    backgroundColor: "#E2E8F0",
  },
  meta: {
    flex: 1,
    justifyContent: "center",
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 6,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  eventBadge: {
    backgroundColor: "#DBEAFE",
  },
  killBadge: {
    backgroundColor: "#FFE4E6",
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  eventBadgeText: {
    color: "#1D4ED8",
  },
  killBadgeText: {
    color: "#BE123C",
  },
  urgentBadge: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  urgentBadgeText: {
    color: "#B45309",
    fontSize: 11,
    fontWeight: "700",
  },
  alertBadge: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  alertBadgeText: {
    color: "#15803D",
    fontSize: 11,
    fontWeight: "700",
  },
  pastBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pastBadgeText: {
    color: "#475569",
    fontSize: 11,
    fontWeight: "700",
  },
  canceledBadge: {
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  canceledBadgeText: {
    color: "#475569",
    fontSize: 11,
    fontWeight: "700",
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 4,
  },
  strikeTitle: {
    textDecorationLine: "line-through",
    color: "#64748B",
  },
  dateText: {
    fontSize: 13,
    color: "#334155",
    fontWeight: "500",
  },
  subText: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  icsButton: {
    backgroundColor: "#2563EB",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  icsButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  cancelPageButton: {
    backgroundColor: "#E11D48",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  cancelPageText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  noUrlText: {
    fontSize: 12,
    color: "#64748B",
    fontStyle: "italic",
  },
  switchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  switchLabel: {
    fontSize: 12,
    color: "#475569",
    fontWeight: "600",
  },
});
