import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import {
  cancelFocusTimerNotification,
  dismissOngoingFocusTimerNotification,
  scheduleFocusTimerNotification,
  showOngoingFocusTimerNotification,
} from "../services/notificationService";
import {
  type ActiveFocusTimer,
  getActiveFocusTimer,
  saveActiveFocusTimer,
} from "../services/secureStorage";
import { COLORS } from "../theme/colors";
import type { ItemResponse } from "../types/api";

interface FocusTimerModalProps {
  visible: boolean;
  task: ItemResponse | null;
  onCompleteTask: (task: ItemResponse, finishedEarly: boolean) => void;
  onTimerStateChange?: (timer: ActiveFocusTimer | null) => void;
  onClose: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function FocusTimerModal({
  visible,
  task,
  onCompleteTask,
  onTimerStateChange,
  onClose,
}: FocusTimerModalProps): React.JSX.Element {
  const totalSeconds = Math.max(60, (task?.time_limit_minutes ?? 25) * 60);
  const [remainingSec, setRemainingSec] = useState<number>(totalSeconds);
  const [running, setRunning] = useState<boolean>(false);
  const [hasStarted, setHasStarted] = useState<boolean>(false);

  const endsAtMsRef = useRef<number | null>(null);
  const completedFiredRef = useRef<boolean>(false);
  const taskRef = useRef<ItemResponse | null>(task);
  taskRef.current = task;

  const handleAutoFinish = useCallback(() => {
    if (completedFiredRef.current || !taskRef.current) {
      return;
    }
    completedFiredRef.current = true;
    endsAtMsRef.current = null;
    setRunning(false);
    setRemainingSec(0);
    const currentTask = taskRef.current;
    void saveActiveFocusTimer(null);
    onTimerStateChange?.(null);
    void dismissOngoingFocusTimerNotification();
    void cancelFocusTimerNotification(currentTask.id);
    onCompleteTask(currentTask, false);
  }, [onCompleteTask, onTimerStateChange]);

  useEffect(() => {
    if (!visible || !task) {
      return;
    }
    let active = true;
    completedFiredRef.current = false;
    const initial = Math.max(60, (task.time_limit_minutes ?? 25) * 60);

    void getActiveFocusTimer().then((saved) => {
      if (!active) {
        return;
      }
      if (saved && saved.taskId === task.id) {
        if (saved.running && saved.endsAtMs !== null) {
          const left = Math.max(0, Math.ceil((saved.endsAtMs - Date.now()) / 1000));
          if (left <= 0) {
            handleAutoFinish();
            return;
          }
          endsAtMsRef.current = saved.endsAtMs;
          setRemainingSec(left);
          setHasStarted(true);
          setRunning(true);
          return;
        }
        endsAtMsRef.current = null;
        setRemainingSec(Math.max(1, saved.remainingSecWhenPaused));
        setHasStarted(true);
        setRunning(false);
        return;
      }
      setRemainingSec(initial);
      setRunning(false);
      setHasStarted(false);
      endsAtMsRef.current = null;
    });

    return () => {
      active = false;
    };
  }, [handleAutoFinish, task, visible]);

  useEffect(() => {
    if (!visible || !running) {
      return;
    }
    const tick = () => {
      if (endsAtMsRef.current === null) {
        return;
      }
      const left = Math.max(0, Math.ceil((endsAtMsRef.current - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 0) {
        handleAutoFinish();
      }
    };
    tick();
    const timer = setInterval(tick, 500);
    const appSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        tick();
      }
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [handleAutoFinish, running, visible]);

  const handleStartOrResume = () => {
    if (!task) {
      return;
    }
    const endsAt = Date.now() + remainingSec * 1000;
    endsAtMsRef.current = endsAt;
    setHasStarted(true);
    setRunning(true);
    const persisted: ActiveFocusTimer = {
      taskId: task.id,
      taskTitle: task.title,
      totalSeconds,
      endsAtMs: endsAt,
      remainingSecWhenPaused: remainingSec,
      running: true,
    };
    void saveActiveFocusTimer(persisted);
    onTimerStateChange?.(persisted);
    const endDate = new Date(endsAt);
    void showOngoingFocusTimerNotification(task.id, task.title, endDate);
    void scheduleFocusTimerNotification(task.id, task.title, endDate);
  };

  const handlePause = () => {
    if (!task) {
      return;
    }
    let left = remainingSec;
    if (endsAtMsRef.current !== null) {
      left = Math.max(0, Math.ceil((endsAtMsRef.current - Date.now()) / 1000));
      setRemainingSec(left);
    }
    endsAtMsRef.current = null;
    setRunning(false);
    const persisted: ActiveFocusTimer = {
      taskId: task.id,
      taskTitle: task.title,
      totalSeconds,
      endsAtMs: null,
      remainingSecWhenPaused: left,
      running: false,
    };
    void saveActiveFocusTimer(persisted);
    onTimerStateChange?.(persisted);
    void dismissOngoingFocusTimerNotification();
    void cancelFocusTimerNotification(task.id);
  };

  const handleFinishEarly = () => {
    if (!task || completedFiredRef.current) {
      return;
    }
    completedFiredRef.current = true;
    endsAtMsRef.current = null;
    setRunning(false);
    void saveActiveFocusTimer(null);
    onTimerStateChange?.(null);
    void dismissOngoingFocusTimerNotification();
    void cancelFocusTimerNotification(task.id);
    onCompleteTask(task, true);
  };

  const handleStopAndClose = () => {
    if (task) {
      void cancelFocusTimerNotification(task.id);
    }
    void dismissOngoingFocusTimerNotification();
    void saveActiveFocusTimer(null);
    onTimerStateChange?.(null);
    endsAtMsRef.current = null;
    setRunning(false);
    onClose();
  };

  const handleMinimize = () => {
    // Keeps timer alive in storage + notification drawer when closing modal or leaving app.
    onClose();
  };

  const radius = 84;
  const strokeWidth = 10;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(1, remainingSec / totalSeconds));
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleMinimize}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.badge}>
              <Ionicons name="timer-outline" size={14} color={COLORS.accent} />
              <Text style={styles.badgeText}>Focus Timer</Text>
            </View>
            <Pressable onPress={handleMinimize} hitSlop={10}>
              <Ionicons name="chevron-down" size={22} color={COLORS.accent} />
            </Pressable>
          </View>

          <Text style={styles.taskTitle} numberOfLines={2}>
            {task?.title ?? "Task"}
          </Text>
          <Text style={styles.subHint}>
            Auto-marks Done when time runs out · {task?.time_limit_minutes ?? 25}m limit
          </Text>

          <View style={styles.ringWrap}>
            <Svg width={200} height={200}>
              <Circle
                cx={100}
                cy={100}
                r={radius}
                stroke={COLORS.surfaceDeep}
                strokeWidth={strokeWidth}
                fill="none"
              />
              <Circle
                cx={100}
                cy={100}
                r={radius}
                stroke={running ? COLORS.accent : COLORS.primary}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${circumference} ${circumference}`}
                strokeDashoffset={strokeDashoffset}
                fill="none"
                rotation={-90}
                origin="100, 100"
              />
            </Svg>
            <View style={styles.clockOverlay}>
              <Text style={styles.clockText}>{formatClock(remainingSec)}</Text>
              <Text style={styles.statusText}>
                {running ? "Focusing..." : hasStarted ? "Paused" : "Ready"}
              </Text>
            </View>
          </View>

          <View style={styles.controlsRow}>
            {running ? (
              <Pressable style={styles.primaryBtn} onPress={handlePause}>
                <Ionicons name="pause" size={18} color={COLORS.white} />
                <Text style={styles.primaryBtnText}>Pause</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.primaryBtn} onPress={handleStartOrResume}>
                <Ionicons name="play" size={18} color={COLORS.white} />
                <Text style={styles.primaryBtnText}>
                  {hasStarted ? "Resume" : "Start Timer"}
                </Text>
              </Pressable>
            )}
          </View>

          <View style={styles.secondaryRow}>
            <Pressable style={styles.stopBtn} onPress={handleStopAndClose}>
              <Text style={styles.stopBtnText}>Stop</Text>
            </Pressable>
            <Pressable style={styles.finishEarlyBtn} onPress={handleFinishEarly}>
              <Ionicons name="checkmark-circle" size={16} color={COLORS.white} />
              <Text style={styles.finishEarlyText}>Finish Early (Done)</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(4, 13, 18, 0.86)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  headerRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  taskTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
  },
  subHint: {
    color: COLORS.textSecondary,
    fontSize: 12,
    textAlign: "center",
  },
  ringWrap: {
    width: 200,
    height: 200,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 6,
  },
  clockOverlay: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  clockText: {
    color: COLORS.textPrimary,
    fontSize: 38,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  statusText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
    marginTop: 2,
  },
  controlsRow: {
    width: "100%",
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 14,
  },
  primaryBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryRow: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
  },
  stopBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  stopBtnText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  finishEarlyBtn: {
    flex: 1.7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.doneGreen,
    paddingVertical: 11,
    borderRadius: 12,
  },
  finishEarlyText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
});
