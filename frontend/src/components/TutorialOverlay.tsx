import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Defs, Mask, Rect } from "react-native-svg";

import { COLORS } from "../theme/colors";
import type { ActiveTab } from "./BottomNavBar";

export type SpotlightKey = "dock" | "addBtn" | "keyBtn" | "searchBtn" | "calendarCard" | "none";

export interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius?: number;
}

interface TutorialOverlayProps {
  visible: boolean;
  hasKeys: boolean;
  targetRect: SpotlightRect | null;
  onStepChange: (tab: ActiveTab, spotlight: SpotlightKey) => void;
  onOpenApiKeys: () => void;
  onComplete: () => void;
}

interface TutorialStep {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  badge: string;
  title: string;
  body: string;
  tip?: string;
  focusTab: ActiveTab;
  spotlight: SpotlightKey;
  isApiKeyStep?: boolean;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    key: "welcome",
    icon: "stats-chart",
    iconColor: COLORS.accent,
    badge: "Step 1 of 6 · Navigation",
    title: "Before48: Scheduler",
    body: "Your Progress dashboard tracks daily completions, streaks, and a 12-week activity heatmap. Use the highlighted dock below to switch between Progress, Events, Tasks, Bills, and Calendar.",
    focusTab: "analytics",
    spotlight: "dock",
  },
  {
    key: "add",
    icon: "add-circle",
    iconColor: COLORS.accent,
    badge: "Step 2 of 6 · Capture or Manual",
    title: "Add Anything with +",
    body: "Tap the highlighted + button to snap a photo, upload a screenshot, or add manually. AI automatically detects single items OR multi-item checklists and schedules so you can review and save them all at once.",
    focusTab: "analytics",
    spotlight: "addBtn",
  },
  {
    key: "api_keys",
    icon: "key",
    iconColor: COLORS.overdueAmber,
    badge: "Step 3 of 6 · AI Keys & Manual Mode",
    title: "Your Own AI Key (or Manual)",
    body: "AI extraction is Before48's core time-saver. Tap the highlighted Key icon to add your own Gemini, OpenAI, or OpenRouter key—your screenshots go only to your chosen provider, never stored on any server. Prefer not to send sensitive screenshots to AI? Manual Entry works 100% offline without any key.",
    tip: "BYOK control: Keys stay in Android Keystore and are sent per-request only when you use Camera or Upload.",
    focusTab: "analytics",
    spotlight: "keyBtn",
    isApiKeyStep: true,
  },
  {
    key: "search",
    icon: "search",
    iconColor: COLORS.accent,
    badge: "Step 4 of 6 · Quick Search",
    title: "Find Anything Fast",
    body: "Tap the highlighted Search icon to filter across all Events, Tasks, and Kill Switches by title, venue, or notes with compact, easy-to-scan cards.",
    focusTab: "analytics",
    spotlight: "searchBtn",
  },
  {
    key: "tasks",
    icon: "git-branch",
    iconColor: COLORS.taskPurple,
    badge: "Step 5 of 6 · Tasks & Habits",
    title: "Swipe Tasks & Auto-Repeat",
    body: "Tasks are grouped into Event-Linked, Daily, Weekly, Monthly, and One-Time sections. Swipe left on a task to mark it Done (or right in Done to undo). Recurring tasks automatically reappear on their next cycle while preserving your streak and heatmap.",
    tip: "← Swipe left = Done   ·   Swipe right in Done = Undo →",
    focusTab: "task",
    spotlight: "none",
  },
  {
    key: "calendar",
    icon: "calendar",
    iconColor: COLORS.eventBlue,
    badge: "Step 6 of 6 · Calendar & Alerts",
    title: "Events & Tasks Calendar",
    body: "Switch between the Events pill (multi-dot markers for Events, Kill Switches, Overdue, and Canceled) and the Tasks pill (4-color count badges for Not Started, Incomplete, Overdue, and Done). Tap any day to inspect items, export .ics, or manage 48h trial alerts.",
    tip: "You can replay this walkthrough anytime inside API Keys / Settings.",
    focusTab: "calendar",
    spotlight: "calendarCard",
  },
];

export function TutorialOverlay({
  visible,
  hasKeys,
  targetRect,
  onStepChange,
  onOpenApiKeys,
  onComplete,
}: TutorialOverlayProps): React.JSX.Element {
  const { width, height } = useWindowDimensions();
  const [stepIndex, setStepIndex] = useState<number>(0);

  useEffect(() => {
    if (visible) {
      setStepIndex(0);
    }
  }, [visible]);

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];

  useEffect(() => {
    if (visible) {
      onStepChange(step.focusTab, step.spotlight);
    }
  }, [onStepChange, step.focusTab, step.spotlight, visible]);

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      onStepChange("analytics", "none");
      onComplete();
    } else {
      setStepIndex((prev) => prev + 1);
    }
  };

  const handleSkip = () => {
    onStepChange("analytics", "none");
    onComplete();
  };

  const pad = 6;
  const hole =
    targetRect && step.spotlight !== "none"
      ? {
          x: Math.max(4, targetRect.x - pad),
          y: Math.max(4, targetRect.y - pad),
          width: Math.min(width - 8, targetRect.width + pad * 2),
          height: Math.min(height - 8, targetRect.height + pad * 2),
          rx: (targetRect.borderRadius ?? 20) + 4,
        }
      : null;

  // Place card opposite the spotlight so it never covers the highlighted control.
  const placeCardAtBottom =
    hole !== null &&
    (step.spotlight === "calendarCard" || hole.y + hole.height < height * 0.45);
  const placeCardAtTop =
    hole !== null && !placeCardAtBottom && hole.y > height * 0.6;

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleSkip}
    >
      <View style={styles.root}>
        <Svg width={width} height={height} style={styles.svgOverlay}>
          <Defs>
            <Mask id="dropdate-spotlight-mask">
              <Rect x={0} y={0} width={width} height={height} fill="white" />
              {hole ? (
                <Rect
                  x={hole.x}
                  y={hole.y}
                  width={hole.width}
                  height={hole.height}
                  rx={hole.rx}
                  ry={hole.rx}
                  fill="black"
                />
              ) : null}
            </Mask>
          </Defs>

          <Rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill="rgba(4, 13, 18, 0.82)"
            mask="url(#dropdate-spotlight-mask)"
          />

          {hole ? (
            <Rect
              x={hole.x}
              y={hole.y}
              width={hole.width}
              height={hole.height}
              rx={hole.rx}
              ry={hole.rx}
              fill="none"
              stroke={COLORS.accent}
              strokeWidth={2.5}
            />
          ) : null}
        </Svg>

        <View
          style={[
            styles.cardContainer,
            placeCardAtBottom && styles.cardBottom,
            placeCardAtTop && styles.cardTop,
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.card}>
            <View style={styles.topRow}>
              <View style={styles.badgeWrap}>
                <View style={styles.iconCircle}>
                  <Ionicons name={step.icon} size={17} color={step.iconColor} />
                </View>
                <Text style={styles.badgeText}>{step.badge}</Text>
              </View>
              <Pressable onPress={handleSkip} hitSlop={10}>
                <Text style={styles.skipText}>Skip</Text>
              </Pressable>
            </View>

            <Text style={styles.title}>{step.title}</Text>
            <Text style={styles.body}>{step.body}</Text>

            {step.tip ? (
              <View style={styles.tipBox}>
                <Ionicons name="shield-checkmark-outline" size={14} color={COLORS.accent} />
                <Text style={styles.tipText}>{step.tip}</Text>
              </View>
            ) : null}

            {step.isApiKeyStep ? (
              <View style={styles.choiceCol}>
                <Pressable style={styles.choicePrimaryBtn} onPress={onOpenApiKeys}>
                  <Ionicons name="key-outline" size={16} color={COLORS.white} />
                  <Text style={styles.choicePrimaryText}>
                    {hasKeys ? "Review API Keys" : "Set Up API Keys Now"}
                  </Text>
                </Pressable>
                <Pressable style={styles.choiceSecondaryBtn} onPress={handleNext}>
                  <Ionicons name="create-outline" size={16} color={COLORS.accent} />
                  <Text style={styles.choiceSecondaryText}>
                    Continue with Manual Mode
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.footerRow}>
              <View style={styles.dotsRow}>
                {TUTORIAL_STEPS.map((item, idx) => (
                  <View
                    key={item.key}
                    style={[styles.dot, idx === stepIndex && styles.dotActive]}
                  />
                ))}
              </View>

              <View style={styles.navBtns}>
                {!isFirst ? (
                  <Pressable
                    style={styles.backBtn}
                    onPress={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  >
                    <Text style={styles.backBtnText}>Back</Text>
                  </Pressable>
                ) : null}
                <Pressable style={styles.nextBtn} onPress={handleNext}>
                  <Text style={styles.nextBtnText}>
                    {isLast ? "Get Started" : "Next"}
                  </Text>
                  {!isLast ? (
                    <Ionicons name="arrow-forward" size={14} color={COLORS.white} />
                  ) : null}
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  svgOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
  },
  cardContainer: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  cardTop: {
    justifyContent: "flex-start",
    paddingTop: 110,
  },
  cardBottom: {
    justifyContent: "flex-end",
    paddingBottom: 34,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 16,
    gap: 9,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  badgeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  skipText: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "700",
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  tipBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 9,
  },
  tipText: {
    flex: 1,
    color: COLORS.accent,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "600",
  },
  choiceCol: {
    gap: 7,
    marginTop: 2,
  },
  choicePrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    borderRadius: 12,
  },
  choicePrimaryText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
  choiceSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 9,
    borderRadius: 12,
  },
  choiceSecondaryText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#224B4B",
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.border,
  },
  dotActive: {
    width: 18,
    backgroundColor: COLORS.accent,
  },
  navBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  backBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceDeep,
  },
  backBtnText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  nextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  nextBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
});
