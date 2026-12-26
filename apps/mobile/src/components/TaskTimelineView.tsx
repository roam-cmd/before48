import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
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
  missedTaskReasons?: Record<string, string>;
  acknowledgedMissedIds?: Set<string>;
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onPressItem: (item: ItemResponse) => void;
  onLongPressItem?: (item: ItemResponse) => void;
  onPressThumb: (item: ItemResponse, source: ProofImageSource) => void;
  onToggleCompleted: (item: ItemResponse, nextVal: boolean) => void;
  onAcknowledgeMissed?: (item: ItemResponse) => void;
  onMoveToToday?: (item: ItemResponse) => void;
  onStartTimer?: (item: ItemResponse) => void;
  onClearDone?: (doneItems: ItemResponse[]) => void;
}

interface TaskSection {
  key: string;
  label: string;
  items: ItemResponse[];
}

function getTaskNodeColor(task: ItemResponse, isMissed: boolean): string {
  if (task.is_completed) {
    return COLORS.doneGreen;
  }
  if (isMissed) {
    return COLORS.killSwitchRed;
  }
  if (isItemOverdue(task)) {
    return COLORS.overdueAmber;
  }
  return COLORS.taskPurple;
}

function TaskTimelineViewComponent({
  tasks,
  events,
  imageSources,
  missedTaskReasons,
  acknowledgedMissedIds,
  selectionMode = false,
  selectedIds,
  onPressItem,
  onLongPressItem,
  onPressThumb,
  onToggleCompleted,
  onAcknowledgeMissed,
  onMoveToToday,
  onStartTimer,
  onClearDone,
}: TaskTimelineViewProps): React.JSX.Element {
  const [showOneTimeDone, setShowOneTimeDone] = useState<boolean>(false);

  const {
    missedTasks,
    linkedGroups,
    activeSections,
    recurringDoneTasks,
    recurringDoneCount,
    oneTimeDoneTasks,
    allOneTimeDoneTasks,
    activeChildrenByTaskId,
    doneChildrenByTaskId,
  } = useMemo(() => {
    const reasons = missedTaskReasons ?? {};
    const eventById = new Map<string, ItemResponse>();
    for (const ev of events) {
      eventById.set(ev.id, ev);
    }

    const activeTaskById = new Map<string, ItemResponse>();
    const doneTaskById = new Map<string, ItemResponse>();
    for (const t of tasks) {
      if (t.is_completed) {
        doneTaskById.set(t.id, t);
      } else {
        activeTaskById.set(t.id, t);
      }
    }

    const activeChildMap = new Map<string, ItemResponse[]>();
    const nestedActiveChildIds = new Set<string>();
    const doneChildMap = new Map<string, ItemResponse[]>();
    const nestedDoneChildIds = new Set<string>();

    for (const t of tasks) {
      if (!t.linked_task_id || t.linked_task_id === t.id) {
        continue;
      }
      if (!t.is_completed && activeTaskById.has(t.linked_task_id)) {
        const parentTask = activeTaskById.get(t.linked_task_id);
        if (parentTask?.linked_task_id === t.id) {
          continue;
        }
        const list = activeChildMap.get(t.linked_task_id) ?? [];
        list.push(t);
        activeChildMap.set(t.linked_task_id, list);
        nestedActiveChildIds.add(t.id);
      } else if (t.is_completed && doneTaskById.has(t.linked_task_id)) {
        const parentTask = doneTaskById.get(t.linked_task_id);
        if (!parentTask || parentTask.linked_task_id === t.id) {
          continue;
        }
        // Keep one-time completed tasks inside "One-Time Done" instead of nesting
        // them under a recurring parent's "Done · Today (Resets next cycle)" section.
        if (t.repeat_frequency === "none" && parentTask.repeat_frequency !== "none") {
          continue;
        }
        const list = doneChildMap.get(t.linked_task_id) ?? [];
        list.push(t);
        doneChildMap.set(t.linked_task_id, list);
        nestedDoneChildIds.add(t.id);
      }
    }

    const missed: { task: ItemResponse; reason: string }[] = [];
    const grouped = new Map<string, { parent: ItemResponse; children: ItemResponse[] }>();
    const daily: ItemResponse[] = [];
    const weekly: ItemResponse[] = [];
    const monthlyYearly: ItemResponse[] = [];
    const oneTime: ItemResponse[] = [];
    const recurringDoneRoots: ItemResponse[] = [];
    const oneTimeDoneRoots: ItemResponse[] = [];

    for (const task of tasks) {
      if (task.is_completed) {
        if (!nestedDoneChildIds.has(task.id)) {
          if (task.repeat_frequency === "none") {
            oneTimeDoneRoots.push(task);
          } else {
            recurringDoneRoots.push(task);
          }
        }
        continue;
      }

      if (nestedActiveChildIds.has(task.id)) {
        continue;
      }

      const isRecurring = task.repeat_frequency !== "none";
      const explicitReason = reasons[task.id];
      const isAcknowledged = acknowledgedMissedIds?.has(task.id) ?? false;
      // Only recurring tasks go into "Missed · Broken Chain" with a Confirm swipe.
      // Overdue one-time tasks stay in ONE-TIME with an "Overdue" label so they never
      // bounce back into Missed the next day or look like a daily task.
      if (isRecurring && !isAcknowledged && (explicitReason || isItemOverdue(task))) {
        missed.push({
          task,
          reason: explicitReason ?? "Overdue",
        });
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

    const collectDoneTree = (roots: ItemResponse[]): ItemResponse[] => {
      const collected: ItemResponse[] = [];
      const walk = (node: ItemResponse, depth: number) => {
        collected.push(node);
        if (depth >= 2) {
          return;
        }
        const kids = doneChildMap.get(node.id) ?? [];
        for (const child of kids) {
          walk(child, depth + 1);
        }
      };
      for (const root of roots) {
        walk(root, 0);
      }
      return collected;
    };

    const allRecurringDone = collectDoneTree(recurringDoneRoots);
    const allOneTimeDone = collectDoneTree(oneTimeDoneRoots);

    return {
      missedTasks: missed,
      linkedGroups: Array.from(grouped.values()),
      activeSections: sections,
      recurringDoneTasks: recurringDoneRoots,
      recurringDoneCount: allRecurringDone.length,
      oneTimeDoneTasks: oneTimeDoneRoots,
      allOneTimeDoneTasks: allOneTimeDone,
      activeChildrenByTaskId: activeChildMap,
      doneChildrenByTaskId: doneChildMap,
    };
  }, [acknowledgedMissedIds, events, missedTaskReasons, tasks]);

  const hasActiveTasks =
    missedTasks.length > 0 || linkedGroups.length > 0 || activeSections.length > 0;

  const getChildMissedReason = (child: ItemResponse): string | undefined => {
    if (
      child.is_completed ||
      child.repeat_frequency === "none" ||
      acknowledgedMissedIds?.has(child.id)
    ) {
      return undefined;
    }
    const explicitReason = missedTaskReasons?.[child.id];
    if (explicitReason) {
      return explicitReason;
    }
    return isItemOverdue(child) ? "Overdue" : undefined;
  };

  const renderNodeRow = (
    task: ItemResponse,
    isFirst: boolean,
    isLast: boolean,
    isConnectedChild: boolean,
    missedReason?: string,
    depth = 0,
  ): React.JSX.Element => {
    const isMissed = Boolean(missedReason);
    const isOneTimeOverdue =
      !task.is_completed && task.repeat_frequency === "none" && isItemOverdue(task);
    const nodeColor = getTaskNodeColor(task, isMissed);
    const source = imageSources[task.id] ?? null;
    const subTasks =
      depth < 2
        ? ((task.is_completed ? doneChildrenByTaskId : activeChildrenByTaskId).get(task.id) ?? [])
        : [];

    const cardContent = (
      <View style={styles.cardSlot}>
        {missedReason ? (
          <View style={styles.missedReasonRow}>
            <View style={styles.missedReasonLeft}>
              <Ionicons name="warning-outline" size={11} color={COLORS.killSwitchRed} />
              <Text style={styles.missedReasonText}>{missedReason}</Text>
            </View>
          </View>
        ) : isOneTimeOverdue && onMoveToToday ? (
          <View style={styles.missedReasonRow}>
            <View style={styles.missedReasonLeft}>
              <Ionicons name="warning-outline" size={11} color={COLORS.overdueAmber} />
              <Text style={[styles.missedReasonText, { color: COLORS.overdueAmber }]}>
                {missedTaskReasons?.[task.id] ?? "Overdue"}
              </Text>
            </View>
            <Pressable
              style={styles.moveTodayBtn}
              onPress={() => onMoveToToday(task)}
              hitSlop={6}
            >
              <Ionicons name="today-outline" size={11} color={COLORS.accent} />
              <Text style={styles.moveTodayText}>Move to Today</Text>
            </Pressable>
          </View>
        ) : null}
        <SwipeableTaskCard
          item={task}
          imageSource={source}
          selectionMode={selectionMode}
          selected={selectedIds?.has(task.id) ?? false}
          swipeRightLabel={isMissed ? "Confirm" : "Done"}
          swipeRightColor={isMissed ? COLORS.primary : COLORS.doneGreen}
          onSwipeRight={
            isMissed && onAcknowledgeMissed
              ? () => onAcknowledgeMissed(task)
              : undefined
          }
          onStartTimer={onStartTimer ? () => onStartTimer(task) : undefined}
          onPressCard={() => onPressItem(task)}
          onLongPress={onLongPressItem ? () => onLongPressItem(task) : undefined}
          onPressThumb={() => {
            if (source) {
              onPressThumb(task, source);
            }
          }}
          onToggleCompleted={(nextVal) => onToggleCompleted(task, nextVal)}
        />
      </View>
    );

    if (!isConnectedChild) {
      return (
        <View key={task.id}>
          {cardContent}
          {subTasks.length > 0 ? (
            <View style={styles.eventChildrenWrap}>
              {subTasks.map((child, cIdx) =>
                renderNodeRow(
                  child,
                  cIdx === 0,
                  cIdx === subTasks.length - 1,
                  true,
                  getChildMissedReason(child),
                  depth + 1,
                ),
              )}
            </View>
          ) : null}
        </View>
      );
    }

    return (
      <View key={task.id} style={depth > 0 ? styles.subTaskIndent : undefined}>
        <View style={styles.nodeRow}>
          <View style={styles.railCol}>
            {isMissed ? (
              <View style={styles.dashedRailTop} />
            ) : (
              <View
                style={[
                  styles.railLineTop,
                  isFirst && styles.railLineTopAttached,
                ]}
              />
            )}

            <View
              style={[
                styles.nodeOuter,
                { borderColor: nodeColor },
                isMissed && styles.missedNodeOuter,
              ]}
            >
              {isMissed ? (
                <Ionicons name="alert" size={10} color={COLORS.killSwitchRed} />
              ) : (
                <View
                  style={[
                    styles.nodeInner,
                    { backgroundColor: task.is_completed ? nodeColor : COLORS.bg },
                  ]}
                />
              )}
            </View>

            {isMissed ? (
              <View
                style={[styles.dashedRailBottom, isLast && styles.dashedRailHidden]}
              />
            ) : (
              <View style={[styles.railLineBottom, isLast && styles.railHidden]} />
            )}
          </View>

          {isMissed ? (
            <View style={styles.brokenConnector}>
              <View style={styles.brokenDash} />
              <View style={styles.brokenDash} />
            </View>
          ) : (
            <View style={styles.branchConnector} />
          )}

          {cardContent}
        </View>

        {subTasks.length > 0 ? (
          <View style={styles.subBranchRow}>
            <View style={styles.railCol}>
              {!isLast ? (
                <View
                  style={isMissed ? styles.dashedRailBottom : styles.railLineBottom}
                />
              ) : null}
            </View>
            <View style={styles.subTasksWrap}>
              {subTasks.map((child, cIdx) =>
                renderNodeRow(
                  child,
                  cIdx === 0,
                  cIdx === subTasks.length - 1,
                  true,
                  getChildMissedReason(child),
                  depth + 1,
                ),
              )}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {hasActiveTasks ? (
        <View style={styles.swipeHintRow}>
          <Ionicons name="arrow-forward" size={12} color={COLORS.accent} />
          <Text style={styles.swipeHintText}>Swipe right on a task to mark Done</Text>
        </View>
      ) : null}

      {missedTasks.length > 0 ? (
        <View style={[styles.sectionBlock, styles.missedSection]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.missedHeaderTitle}>
              <Ionicons name="alert-circle" size={14} color={COLORS.killSwitchRed} />
              <Text style={[styles.sectionHeading, styles.missedHeading]}>
                Missed · Broken Chain ({missedTasks.length})
              </Text>
            </View>
            <Text style={styles.missedSubHint}>Swipe right to confirm</Text>
          </View>
          {missedTasks.map(({ task, reason }, idx) =>
            renderNodeRow(task, idx === 0, idx === missedTasks.length - 1, false, reason),
          )}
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

              <View style={styles.eventChildrenWrap}>
                {children.map((child, idx) =>
                  renderNodeRow(
                    child,
                    idx === 0,
                    idx === children.length - 1,
                    true,
                    getChildMissedReason(child),
                  ),
                )}
              </View>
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

      {recurringDoneTasks.length > 0 ? (
        <View style={[styles.sectionBlock, styles.doneSection]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.doneTitleWrap}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.doneGreen} />
              <Text style={[styles.sectionHeading, styles.doneHeading]}>
                Done · Today ({recurringDoneCount})
              </Text>
            </View>
            <Text style={styles.doneHintText}>Resets next cycle</Text>
          </View>
          {recurringDoneTasks.map((task, idx) =>
            renderNodeRow(task, idx === 0, idx === recurringDoneTasks.length - 1, false),
          )}
        </View>
      ) : null}

      {oneTimeDoneTasks.length > 0 ? (
        <View style={[styles.sectionBlock, styles.doneSection]}>
          <Pressable
            style={styles.oneTimeDoneHeader}
            onPress={() => setShowOneTimeDone((prev) => !prev)}
          >
            <View style={styles.doneTitleWrap}>
              <Ionicons name="checkmark-done-circle" size={15} color={COLORS.accent} />
              <Text style={[styles.sectionHeading, styles.oneTimeDoneHeading]}>
                One-Time Done ({allOneTimeDoneTasks.length})
              </Text>
            </View>
            <View style={styles.oneTimeDoneRight}>
              {!showOneTimeDone ? (
                <Text style={styles.doneHintText}>Auto-deletes after 30d</Text>
              ) : null}
              {showOneTimeDone && !selectionMode && onClearDone ? (
                <Pressable
                  style={styles.clearDoneBtn}
                  onPress={(e) => {
                    e.stopPropagation();
                    onClearDone(allOneTimeDoneTasks);
                  }}
                >
                  <Ionicons name="trash-outline" size={12} color="#FDA4AF" />
                  <Text style={styles.clearDoneText}>Clear</Text>
                </Pressable>
              ) : null}
              <Ionicons
                name={showOneTimeDone ? "chevron-up" : "chevron-down"}
                size={16}
                color={COLORS.accent}
              />
            </View>
          </Pressable>
          {showOneTimeDone ? (
            <>
              <View style={styles.swipeHintRow}>
                <Ionicons name="arrow-back" size={12} color={COLORS.accent} />
                <Text style={styles.swipeHintText}>Swipe left on a task to Undo</Text>
              </View>
              {oneTimeDoneTasks.map((task, idx) =>
                renderNodeRow(task, idx === 0, idx === oneTimeDoneTasks.length - 1, false),
              )}
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export const TaskTimelineView = React.memo(TaskTimelineViewComponent);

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
  missedSection: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#3D1F28",
  },
  missedHeaderTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  missedHeading: {
    color: COLORS.killSwitchRed,
  },
  missedSubHint: {
    color: "#FDA4AF",
    fontSize: 10.5,
    fontWeight: "600",
  },
  missedReasonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  missedReasonLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
  },
  moveTodayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  moveTodayText: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: "700",
  },
  missedReasonText: {
    color: "#FDA4AF",
    fontSize: 10.5,
    fontWeight: "700",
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
  clearDoneBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#3D1520",
    borderWidth: 1,
    borderColor: "#7F1D1D",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  clearDoneText: {
    color: "#FDA4AF",
    fontSize: 11,
    fontWeight: "700",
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
  railLineTopAttached: {
    marginTop: -8,
    height: 32,
  },
  railLineBottom: {
    width: 2,
    flex: 1,
    backgroundColor: COLORS.primary,
  },
  railHidden: {
    backgroundColor: "transparent",
  },
  dashedRailTop: {
    width: 2,
    height: 36,
    borderLeftWidth: 2,
    borderStyle: "dashed",
    borderColor: COLORS.killSwitchRed,
    opacity: 0.75,
  },
  dashedRailBottom: {
    width: 2,
    flex: 1,
    borderLeftWidth: 2,
    borderStyle: "dashed",
    borderColor: COLORS.killSwitchRed,
    opacity: 0.75,
  },
  dashedRailHidden: {
    borderColor: "transparent",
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
  missedNodeOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.8,
    backgroundColor: "#31141E",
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
  brokenConnector: {
    width: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 44,
    height: 2,
  },
  brokenDash: {
    width: 4,
    height: 2,
    borderRadius: 1,
    backgroundColor: COLORS.killSwitchRed,
    opacity: 0.8,
  },
  cardSlot: {
    flex: 1,
    paddingTop: 4,
  },
  subBranchRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  subTasksWrap: {
    flex: 1,
    marginLeft: 14,
  },
  subTaskIndent: {
    marginLeft: 0,
  },
  eventChildrenWrap: {
    marginLeft: 15,
    marginTop: -2,
  },
  oneTimeDoneHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  oneTimeDoneHeading: {
    color: COLORS.accent,
  },
  oneTimeDoneRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
