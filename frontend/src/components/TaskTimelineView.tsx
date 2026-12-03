import { Ionicons } from "@expo/vector-icons";
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";
import type { ItemResponse } from "../types/api";
import { isItemOverdue } from "../utils/calendarUtils";
import { formatCardDateTime } from "../utils/dateUtils";
import type { ProofImageSource } from "./ProofZoomModal";
import { SwipeableTaskCard } from "./SwipeableTaskCard";

interface TaskTimelineViewProps {
  tasks: ItemResponse[];
  events: ItemResponse[];
  imageSources: Record<string, ProofImageSource>;
  onPressItem: (item: ItemResponse) => void;
  onPressThumb: (item: ItemResponse, source: ProofImageSource) => void;
  onToggleCompleted: (item: ItemResponse, nextVal: boolean) => void;
}

interface TaskSection {
  key: string;
  label: string;
  items: ItemResponse[];
}

function getTaskNodeColor(task: ItemResponse): string {
  if (task.is_completed) {
    return COLORS.doneGreen;
  }
  if (isItemOverdue(task)) {
    return COLORS.overdueAmber;
  }
  return COLORS.taskPurple;
}

export function TaskTimelineView({
  tasks,
  events,
  imageSources,
  onPressItem,
  onPressThumb,
  onToggleCompleted,
}: TaskTimelineViewProps): React.JSX.Element {
  const { linkedGroups, activeSections, doneTasks } = useMemo(() => {
    const eventById = new Map<string, ItemResponse>();
    for (const ev of events) {
      eventById.set(ev.id, ev);
    }

    const grouped = new Map<string, { parent: ItemResponse; children: ItemResponse[] }>();
    const daily: ItemResponse[] = [];
    const weekly: ItemResponse[] = [];
    const monthlyYearly: ItemResponse[] = [];
    const oneTime: ItemResponse[] = [];
    const done: ItemResponse[] = [];

    for (const task of tasks) {
      if (task.is_completed) {
        done.push(task);
        continue;
      }

      const parent = task.linked_event_id ? eventById.get(task.linked_event_id) : undefined;
      if (parent) {
        const entry = grouped.get(parent.id) ?? { parent, children: [] };
        entry.children.push(task);
        grouped.set(parent.id, entry);
        continue;
      }

      if (task.repeat_frequency === "daily") {
        daily.push(task);
      } else if (task.repeat_frequency === "weekly") {
        weekly.push(task);
      } else if (
        task.repeat_frequency === "monthly" ||
        task.repeat_frequency === "yearly"
      ) {
        monthlyYearly.push(task);
      } else {
        oneTime.push(task);
      }
    }

    const sections: TaskSection[] = [];
    if (daily.length > 0) {
      sections.push({ key: "daily", label: "Daily", items: daily });
    }
    if (weekly.length > 0) {
      sections.push({ key: "weekly", label: "Weekly", items: weekly });
    }
    if (monthlyYearly.length > 0) {
      sections.push({ key: "monthly_yearly", label: "Monthly & Yearly", items: monthlyYearly });
    }
    if (oneTime.length > 0) {
      sections.push({ key: "one_time", label: "One-Time", items: oneTime });
    }

    return {
      linkedGroups: Array.from(grouped.values()),
      activeSections: sections,
      doneTasks: done,
    };
  }, [events, tasks]);

  const hasActiveTasks = linkedGroups.length > 0 || activeSections.length > 0;

  const renderNodeRow = (
    task: ItemResponse,
    isFirst: boolean,
    isLast: boolean,
    branchedFromEvent: boolean,
  ) => {
    const nodeColor = getTaskNodeColor(task);
    const source = imageSources[task.id] ?? null;

    return (
      <View key={task.id} style={styles.nodeRow}>
        <View style={styles.railCol}>
          <View
            style={[
              styles.railLineTop,
              isFirst && !branchedFromEvent && styles.railHidden,
            ]}
          />
          <View style={[styles.nodeOuter, { borderColor: nodeColor }]}>
            <View
              style={[
                styles.nodeInner,
                { backgroundColor: task.is_completed ? nodeColor : COLORS.bg },
              ]}
            />
          </View>
          <View style={[styles.railLineBottom, isLast && styles.railHidden]} />
        </View>

        <View style={styles.branchConnector} />

        <View style={styles.cardSlot}>
          <SwipeableTaskCard
            item={task}
            imageSource={source}
            onPressCard={() => onPressItem(task)}
            onPressThumb={() => {
              if (source) {
                onPressThumb(task, source);
              }
            }}
            onToggleCompleted={(nextVal) => onToggleCompleted(task, nextVal)}
          />
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {hasActiveTasks ? (
        <View style={styles.swipeHintRow}>
          <Ionicons name="arrow-back" size={12} color={COLORS.accent} />
          <Text style={styles.swipeHintText}>Swipe left on a task to mark Done</Text>
        </View>
      ) : null}

      {linkedGroups.length > 0 ? (
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Linked to Events</Text>
            <Text style={styles.sectionCount}>{linkedGroups.length}</Text>
          </View>
          {linkedGroups.map(({ parent, children }) => (
            <View key={parent.id} style={styles.groupBlock}>
              <Pressable style={styles.eventParentNode} onPress={() => onPressItem(parent)}>
                <View style={styles.eventDotOuter}>
                  <Ionicons name="calendar" size={14} color={COLORS.eventBlue} />
                </View>
                <View style={styles.eventParentMeta}>
                  <Text style={styles.eventParentTitle} numberOfLines={1}>
                    {parent.title}
                  </Text>
                  <Text style={styles.eventParentDate}>
                    {formatCardDateTime(parent.event_start, parent.is_all_day)} ·{" "}
                    {children.length} linked {children.length === 1 ? "task" : "tasks"}
                  </Text>
                </View>
              </Pressable>

              {children.map((child, idx) =>
                renderNodeRow(child, idx === 0, idx === children.length - 1, true),
              )}
            </View>
          ))}
        </View>
      ) : null}

      {activeSections.map((section) => (
        <View key={section.key} style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>{section.label}</Text>
            <Text style={styles.sectionCount}>{section.items.length}</Text>
          </View>
          {section.items.map((task, idx) =>
            renderNodeRow(task, idx === 0, idx === section.items.length - 1, false),
          )}
        </View>
      ))}

      {doneTasks.length > 0 ? (
        <View style={[styles.sectionBlock, styles.doneSection]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.doneTitleWrap}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.doneGreen} />
              <Text style={[styles.sectionHeading, styles.doneHeading]}>
                Done ({doneTasks.length})
              </Text>
            </View>
            <Text style={styles.doneHintText}>Swipe right to undo →</Text>
          </View>
          {doneTasks.map((task, idx) =>
            renderNodeRow(task, idx === 0, idx === doneTasks.length - 1, false),
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 24,
  },
  swipeHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 10,
    marginLeft: 4,
    opacity: 0.8,
  },
  swipeHintText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "600",
  },
  sectionBlock: {
    marginBottom: 14,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionHeading: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  sectionCount: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  doneSection: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  doneTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  doneHeading: {
    color: "#86EFAC",
  },
  doneHintText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  groupBlock: {
    marginBottom: 10,
  },
  eventParentNode: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 2,
  },
  eventDotOuter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#0C3547",
    borderWidth: 1.5,
    borderColor: COLORS.eventBlue,
    alignItems: "center",
    justifyContent: "center",
  },
  eventParentMeta: {
    flex: 1,
  },
  eventParentTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
  eventParentDate: {
    color: COLORS.accent,
    fontSize: 11,
    marginTop: 2,
  },
  nodeRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  railCol: {
    width: 22,
    alignItems: "center",
  },
  railLineTop: {
    width: 2,
    height: 24,
    backgroundColor: COLORS.primary,
  },
  railLineBottom: {
    width: 2,
    flex: 1,
    backgroundColor: COLORS.primary,
  },
  railHidden: {
    backgroundColor: "transparent",
  },
  nodeOuter: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
  nodeInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  branchConnector: {
    width: 10,
    height: 2,
    backgroundColor: COLORS.accent,
    marginTop: 30,
    opacity: 0.75,
  },
  cardSlot: {
    flex: 1,
    paddingTop: 4,
  },
});
