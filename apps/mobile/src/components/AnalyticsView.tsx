import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";

import { COLORS } from "../theme/colors";
import type { AnalyticsResponse, HeatmapDay } from "../types/api";

interface AnalyticsViewProps {
  analytics: AnalyticsResponse | null;
  onPressItemId?: (itemId: string) => void;
}

const HEATMAP_COLORS = [
  "#120B06", // level 0 (none)
  "#2F1E0E", // level 1 (dark brown)
  "#54391C", // level 2 (warm brown)
  "#A38B69", // level 3 (light tan)
  "#FFFFFF", // level 4 (white)
] as const;

const MISSED_COLORS = [
  "#5C1D2A", // 1 missed
  "#881337", // 2 missed
  "#BE123C", // 3-4 missed
  "#F43F5E", // 5+ missed
] as const;

const LEFT_AXIS_W = 28;
const TOP_AXIS_H = 18;
const WEEKS = 12;
const DAYS_PER_WEEK = 7;

function getMissedColor(missed: number): string {
  if (missed <= 1) {
    return MISSED_COLORS[0];
  }
  if (missed === 2) {
    return MISSED_COLORS[1];
  }
  if (missed <= 4) {
    return MISSED_COLORS[2];
  }
  return MISSED_COLORS[3];
}

function formatShortTooltipDate(ymd: string): string {
  const parsed = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return ymd;
  }
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function AnalyticsViewComponent({
  analytics,
  onPressItemId,
}: AnalyticsViewProps): React.JSX.Element {
  const { width: windowWidth } = useWindowDimensions();
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState<boolean>(false);

  const monthLabels = useMemo(() => {
    if (!analytics || analytics.heatmap.length === 0) {
      return [] as { col: number; label: string }[];
    }
    const labels: { col: number; label: string }[] = [];
    let lastMonth = -1;
    for (let col = 0; col < WEEKS; col += 1) {
      const idx = col * DAYS_PER_WEEK;
      const day = analytics.heatmap[idx];
      if (!day) {
        continue;
      }
      const parsed = new Date(`${day.date}T00:00:00`);
      const m = parsed.getMonth();
      if (m !== lastMonth) {
        lastMonth = m;
        labels.push({
          col,
          label: parsed.toLocaleDateString(undefined, { month: "short" }),
        });
      }
    }
    return labels;
  }, [analytics]);

  if (!analytics) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyText}>No analytics data available yet.</Text>
      </View>
    );
  }

  const isCompact = windowWidth < 380;
  const cardInnerWidth = Math.max(220, windowWidth - 60);
  const cellGap = isCompact ? 3 : 4;
  const cellSize = Math.max(
    11,
    Math.min(18, Math.floor((cardInnerWidth - LEFT_AXIS_W - (WEEKS - 1) * cellGap) / WEEKS)),
  );
  const cellStep = cellSize + cellGap;
  const gridWidth = LEFT_AXIS_W + WEEKS * cellSize + (WEEKS - 1) * cellGap;
  const gridHeight = TOP_AXIS_H + DAYS_PER_WEEK * cellSize + (DAYS_PER_WEEK - 1) * cellGap;

  const maxWeekly = Math.max(
    1,
    ...analytics.weekly_bars.map((b) => Math.max(b.completed, b.missed)),
  );
  const barChartW = Math.max(220, Math.min(340, cardInnerWidth));
  const barChartH = 112;
  const barTopPad = 14;
  const barBottomPad = 24;
  const usableBarH = barChartH - barTopPad - barBottomPad;
  const barStep = barChartW / Math.max(1, analytics.weekly_bars.length);

  return (
    <View style={styles.container}>
      {/* KPI Row */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <View style={styles.kpiIconRow}>
            <Ionicons name="checkmark-done-outline" size={14} color={COLORS.doneGreen} />
            <Text
              style={styles.kpiLabel}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              Done Today
            </Text>
          </View>
          <Text
            style={styles.kpiValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.done_today}
          </Text>
          <Text
            style={styles.kpiSub}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.total_tasks_completed} total
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiIconRow}>
            <Ionicons name="flame-outline" size={14} color={COLORS.overdueAmber} />
            <Text
              style={styles.kpiLabel}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              Streak
            </Text>
          </View>
          <Text
            style={styles.kpiValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.current_streak_days}d
          </Text>
          <Text
            style={styles.kpiSub}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.weekly_completion_rate}% this wk
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiIconRow}>
            <Ionicons name="calendar-outline" size={14} color={COLORS.eventBlue} />
            <Text
              style={styles.kpiLabel}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              Upcoming
            </Text>
          </View>
          <Text
            style={styles.kpiValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.upcoming_events_count}
          </Text>
          <Text
            style={styles.kpiSub}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {analytics.active_kill_switches_count} bills
          </Text>
        </View>
      </View>

      {/* Bklit-Styled 12-Week Activity Heatmap */}
      <View style={styles.chartCard}>
        <View style={styles.chartHeaderRow}>
          <View style={styles.chartHeaderLeft}>
            <Text style={styles.chartTitle}>Activity Heatmap</Text>
            <Text style={styles.chartSubtitle}>12-week momentum across tasks &amp; events</Text>
          </View>
          {selectedDay ? (
            <Pressable
              style={styles.tooltipPill}
              onPress={() => setBreakdownOpen(true)}
            >
              <Text style={styles.tooltipText} numberOfLines={1}>
                {formatShortTooltipDate(selectedDay.date)} · {selectedDay.count} done
                {selectedDay.missed > 0 ? ` · ${selectedDay.missed} missed` : ""}
              </Text>
              <Ionicons name="chevron-forward" size={12} color={COLORS.accent} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.svgCenter}>
          <Svg width={gridWidth} height={gridHeight}>
            {monthLabels.map((m) => (
              <SvgText
                key={`${m.col}-${m.label}`}
                x={LEFT_AXIS_W + m.col * cellStep}
                y={12}
                fontSize={10}
                fill={COLORS.accent}
                fontWeight="600"
              >
                {m.label}
              </SvgText>
            ))}

            {[
              { row: 0, text: "Mon" },
              { row: 2, text: "Wed" },
              { row: 4, text: "Fri" },
            ].map((axis) => (
              <SvgText
                key={axis.text}
                x={0}
                y={TOP_AXIS_H + axis.row * cellStep + Math.round(cellSize * 0.72)}
                fontSize={10}
                fill={COLORS.textMuted}
                fontWeight="600"
              >
                {axis.text}
              </SvgText>
            ))}

            {analytics.heatmap.map((day, idx) => {
              const col = Math.floor(idx / DAYS_PER_WEEK);
              const row = idx % DAYS_PER_WEEK;
              const x = LEFT_AXIS_W + col * cellStep;
              const y = TOP_AXIS_H + row * cellStep;
              const isZeroDoneMissed = day.missed > 0 && day.count === 0;
              const fill = isZeroDoneMissed
                ? getMissedColor(day.missed)
                : HEATMAP_COLORS[Math.min(4, Math.max(0, day.level))];
              const isSelected = selectedDay?.date === day.date;
              return (
                <Rect
                  key={day.date}
                  x={x}
                  y={y}
                  width={cellSize}
                  height={cellSize}
                  rx={3.5}
                  ry={3.5}
                  fill={fill}
                  stroke={isSelected ? COLORS.white : isZeroDoneMissed ? "#9F1239" : COLORS.border}
                  strokeWidth={isSelected ? 1.5 : 0.6}
                  onPress={() => setSelectedDay(day)}
                />
              );
            })}
          </Svg>
        </View>

        <View style={styles.heatmapLegend}>
          <View style={styles.scaleLegendRow}>
            <Text style={styles.legendText}>Missed</Text>
            {MISSED_COLORS.map((color) => (
              <View key={color} style={[styles.legendSwatch, { backgroundColor: color }]} />
            ))}
          </View>
          <View style={styles.scaleLegendRow}>
            <Text style={styles.legendText}>Done</Text>
            {HEATMAP_COLORS.map((color) => (
              <View key={color} style={[styles.legendSwatch, { backgroundColor: color }]} />
            ))}
          </View>
        </View>
      </View>

      {/* Bklit-Styled 7-Day Done vs. Missed Bar Chart */}
      <View style={styles.chartCard}>
        <View style={styles.chartHeaderRow}>
          <View style={styles.chartHeaderLeft}>
            <Text style={styles.chartTitle}>Last 7 Days</Text>
            <Text style={styles.chartSubtitle}>Done vs. missed scheduled tasks</Text>
          </View>
          <View
            style={[
              styles.ratePill,
              analytics.missed_this_week > 0 && styles.ratePillWarn,
            ]}
          >
            <Text style={styles.ratePillText}>
              {analytics.weekly_completion_rate}% · {analytics.missed_this_week} missed
            </Text>
          </View>
        </View>

        <View style={styles.svgCenter}>
          <Svg width={barChartW} height={barChartH}>
            {[0, 0.5, 1].map((ratio) => {
              const y = barTopPad + usableBarH * (1 - ratio);
              return (
                <Line
                  key={ratio}
                  x1={0}
                  x2={barChartW}
                  y1={y}
                  y2={y}
                  stroke="#3A2817"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
              );
            })}

            {analytics.weekly_bars.map((bar, idx) => {
              const doneW = 12;
              const missedW = 10;
              const gap = 3;
              const groupW = doneW + gap + missedW;
              const cx = idx * barStep + barStep / 2;
              const leftX = cx - groupW / 2;
              const rightX = leftX + doneW + gap;

              const doneH =
                bar.completed > 0 ? Math.max(8, (bar.completed / maxWeekly) * usableBarH) : 4;
              const doneY = barTopPad + (usableBarH - doneH);

              const missedH =
                bar.missed > 0 ? Math.max(8, (bar.missed / maxWeekly) * usableBarH) : 4;
              const missedY = barTopPad + (usableBarH - missedH);

              const isToday = idx === analytics.weekly_bars.length - 1;
              return (
                <React.Fragment key={bar.date}>
                  <Rect
                    x={leftX}
                    y={doneY}
                    width={doneW}
                    height={doneH}
                    rx={4}
                    ry={4}
                    fill={
                      bar.completed === 0
                        ? "#120B06"
                        : isToday
                          ? COLORS.accent
                          : COLORS.primary
                    }
                  />
                  <Rect
                    x={rightX}
                    y={missedY}
                    width={missedW}
                    height={missedH}
                    rx={4}
                    ry={4}
                    fill={bar.missed > 0 ? COLORS.killSwitchRed : "#1A1109"}
                  />
                  {bar.completed > 0 ? (
                    <SvgText
                      x={leftX + doneW / 2}
                      y={doneY - 4}
                      fontSize={9}
                      fill={COLORS.textPrimary}
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {bar.completed}
                    </SvgText>
                  ) : null}
                  {bar.missed > 0 ? (
                    <SvgText
                      x={rightX + missedW / 2}
                      y={missedY - 4}
                      fontSize={9}
                      fill="#FDA4AF"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {bar.missed}
                    </SvgText>
                  ) : null}
                  <SvgText
                    x={cx}
                    y={barChartH - 6}
                    fontSize={11}
                    fill={isToday ? COLORS.textPrimary : COLORS.accent}
                    fontWeight={isToday ? "700" : "500"}
                    textAnchor="middle"
                  >
                    {bar.label}
                  </SvgText>
                </React.Fragment>
              );
            })}
          </Svg>
        </View>

        <View style={styles.barLegendRow}>
          <View style={styles.missedLegendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: COLORS.primary }]} />
            <Text style={styles.legendText}>Done</Text>
          </View>
          <View style={styles.missedLegendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: COLORS.killSwitchRed }]} />
            <Text style={styles.legendText}>Missed</Text>
          </View>
        </View>
      </View>

      <Modal
        visible={breakdownOpen && selectedDay !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setBreakdownOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setBreakdownOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => undefined}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {selectedDay ? formatShortTooltipDate(selectedDay.date) : ""}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {selectedDay?.count ?? 0} done · {selectedDay?.missed ?? 0} missed
                </Text>
              </View>
              <Pressable onPress={() => setBreakdownOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={COLORS.accent} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalList} contentContainerStyle={styles.modalListContent}>
              {(() => {
                const detail = selectedDay
                  ? analytics.day_details?.[selectedDay.date]
                  : undefined;
                const doneItems = detail?.done ?? [];
                const missedItems = detail?.missed ?? [];

                if (doneItems.length === 0 && missedItems.length === 0) {
                  return (
                    <Text style={styles.modalEmptyText}>
                      No recorded tasks or events for this day.
                    </Text>
                  );
                }

                return (
                  <>
                    {missedItems.length > 0 ? (
                      <View style={styles.modalSection}>
                        <Text style={styles.modalMissedHeading}>
                          Missed ({missedItems.length})
                        </Text>
                        {missedItems.map((entry, idx) => (
                          <Pressable
                            key={`m-${entry.id}-${idx}`}
                            style={styles.modalRow}
                            disabled={Boolean(entry.is_deleted)}
                            onPress={() => {
                              setBreakdownOpen(false);
                              onPressItemId?.(entry.id);
                            }}
                          >
                            <Ionicons
                              name="alert-circle"
                              size={16}
                              color={COLORS.killSwitchRed}
                            />
                            <Text style={styles.modalRowTitle} numberOfLines={1}>
                              {entry.title}
                            </Text>
                            {entry.is_deleted ? (
                              <Text style={styles.deletedTag}>Deleted</Text>
                            ) : (
                              <Ionicons
                                name="chevron-forward"
                                size={14}
                                color={COLORS.textMuted}
                              />
                            )}
                          </Pressable>
                        ))}
                      </View>
                    ) : null}

                    {doneItems.length > 0 ? (
                      <View style={styles.modalSection}>
                        <Text style={styles.modalDoneHeading}>
                          Completed ({doneItems.length})
                        </Text>
                        {doneItems.map((entry, idx) => (
                          <Pressable
                            key={`d-${entry.id}-${idx}`}
                            style={styles.modalRow}
                            disabled={Boolean(entry.is_deleted)}
                            onPress={() => {
                              setBreakdownOpen(false);
                              onPressItemId?.(entry.id);
                            }}
                          >
                            <Ionicons
                              name="checkmark-circle"
                              size={16}
                              color={COLORS.doneGreen}
                            />
                            <Text style={styles.modalRowTitle} numberOfLines={1}>
                              {entry.title}
                            </Text>
                            {entry.is_deleted ? (
                              <Text style={styles.deletedTag}>Deleted</Text>
                            ) : (
                              <Ionicons
                                name="chevron-forward"
                                size={14}
                                color={COLORS.textMuted}
                              />
                            )}
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export const AnalyticsView = React.memo(AnalyticsViewComponent);

const styles = StyleSheet.create({
  container: {
    gap: 12,
    paddingBottom: 20,
  },
  emptyWrap: {
    paddingVertical: 40,
    alignItems: "center",
  },
  emptyText: {
    color: COLORS.accent,
    fontSize: 14,
  },
  kpiRow: {
    flexDirection: "row",
    gap: 8,
  },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 11,
    gap: 4,
  },
  kpiIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  kpiLabel: {
    flexShrink: 1,
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
  },
  kpiValue: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: "800",
  },
  kpiSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  chartCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 20,
    padding: 14,
  },
  chartHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 10,
    gap: 8,
  },
  chartHeaderLeft: {
    flex: 1,
    minWidth: 0,
  },
  chartTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "800",
  },
  chartSubtitle: {
    color: COLORS.accent,
    fontSize: 12,
    marginTop: 2,
    marginBottom: 8,
  },
  tooltipPill: {
    flexShrink: 0,
    maxWidth: "60%",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  tooltipText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "700",
  },
  svgCenter: {
    alignItems: "center",
    paddingVertical: 4,
  },
  heatmapLegend: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    rowGap: 6,
    columnGap: 10,
    marginTop: 8,
  },
  scaleLegendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  missedLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  barLegendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
    marginTop: 6,
  },
  ratePill: {
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  ratePillWarn: {
    borderColor: "#881337",
    backgroundColor: "#2D121B",
  },
  ratePillText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "700",
  },
  legendSwatch: {
    width: 11,
    height: 11,
    borderRadius: 3,
    borderWidth: 0.5,
    borderColor: COLORS.border,
  },
  legendText: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: "600",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.82)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 18,
    maxHeight: "72%",
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: "800",
  },
  modalSubtitle: {
    color: COLORS.accent,
    fontSize: 12,
    marginTop: 2,
  },
  modalList: {
    maxHeight: 340,
  },
  modalListContent: {
    gap: 14,
  },
  modalEmptyText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 16,
  },
  modalSection: {
    gap: 6,
  },
  modalMissedHeading: {
    color: "#FDA4AF",
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  modalDoneHeading: {
    color: "#86EFAC",
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  modalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  modalRowTitle: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: "600",
  },
  deletedTag: {
    color: COLORS.textMuted,
    fontSize: 10.5,
    fontWeight: "700",
    backgroundColor: COLORS.surface,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
});
