import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef } from "react";
import { Animated, PanResponder, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";
import type { ItemResponse } from "../types/api";
import { ItemCard } from "./ItemCard";
import type { ProofImageSource } from "./ProofZoomModal";

interface SwipeableTaskCardProps {
  item: ItemResponse;
  imageSource: ProofImageSource | null;
  selectionMode?: boolean;
  selected?: boolean;
  swipeRightLabel?: string;
  swipeRightColor?: string;
  onSwipeRight?: () => void;
  onStartTimer?: () => void;
  onPressCard: () => void;
  onLongPress?: () => void;
  onPressThumb: () => void;
  onToggleCompleted: (nextVal: boolean) => void;
}

const SWIPE_TRIGGER_PX = 64;
const SWIPE_MAX_PX = 108;
const NOOP = (): void => undefined;

function SwipeableTaskCardComponent({
  item,
  imageSource,
  selectionMode = false,
  selected = false,
  swipeRightLabel = "Done",
  swipeRightColor = COLORS.doneGreen,
  onSwipeRight,
  onStartTimer,
  onPressCard,
  onLongPress,
  onPressThumb,
  onToggleCompleted,
}: SwipeableTaskCardProps): React.JSX.Element {
  const translateX = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useMemo(
    () =>
      translateX.interpolate({
        inputRange: [-12, -2, 0, 2, 12],
        outputRange: [1, 0.25, 0, 0.25, 1],
        extrapolate: "clamp",
      }),
    [translateX],
  );
  const isCompletedRef = useRef(item.is_completed);
  isCompletedRef.current = item.is_completed;
  const selectionModeRef = useRef(selectionMode);
  selectionModeRef.current = selectionMode;
  const onToggleRef = useRef(onToggleCompleted);
  onToggleRef.current = onToggleCompleted;
  const onSwipeRightRef = useRef(onSwipeRight);
  onSwipeRightRef.current = onSwipeRight;

  const snapBack = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 6,
      speed: 18,
    }).start();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => {
          if (selectionModeRef.current) {
            return false;
          }
          const isHorizontal =
            Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4;
          if (!isHorizontal) {
            return false;
          }
          // Active tasks swipe right (dx > 0); Done tasks swipe left (dx < 0).
          return isCompletedRef.current ? gesture.dx < 0 : gesture.dx > 0;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, gesture) => {
          if (isCompletedRef.current) {
            const clamped = Math.min(0, Math.max(-SWIPE_MAX_PX, gesture.dx));
            translateX.setValue(clamped);
          } else {
            const clamped = Math.max(0, Math.min(SWIPE_MAX_PX, gesture.dx));
            translateX.setValue(clamped);
          }
        },
        onPanResponderRelease: (_, gesture) => {
          const triggered = isCompletedRef.current
            ? gesture.dx <= -SWIPE_TRIGGER_PX
            : gesture.dx >= SWIPE_TRIGGER_PX;
          snapBack();
          if (triggered) {
            if (!isCompletedRef.current && onSwipeRightRef.current) {
              onSwipeRightRef.current();
            } else {
              onToggleRef.current(!isCompletedRef.current);
            }
          }
        },
        onPanResponderTerminate: () => {
          snapBack();
        },
      }),
    [translateX],
  );

  return (
    <View style={styles.wrapper}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.backdrop,
          item.is_completed
            ? styles.backdropUndo
            : [styles.backdropDone, { backgroundColor: swipeRightColor }],
          { opacity: backdropOpacity },
        ]}
      >
        {item.is_completed ? (
          <View style={styles.actionLabelRow}>
            <Text style={styles.actionText}>Undo</Text>
            <Ionicons name="arrow-undo" size={16} color={COLORS.white} />
          </View>
        ) : (
          <View style={styles.actionLabelRow}>
            <Ionicons
              name={onSwipeRight ? "arrow-down-circle" : "checkmark-circle"}
              size={18}
              color={COLORS.white}
            />
            <Text style={styles.actionText}>{swipeRightLabel}</Text>
          </View>
        )}
      </Animated.View>

      <Animated.View
        style={{ transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        <ItemCard
          item={item}
          imageSource={imageSource}
          compact
          noBottomMargin
          selectionMode={selectionMode}
          selected={selected}
          onPressCard={onPressCard}
          onLongPress={onLongPress}
          onPressThumb={onPressThumb}
          onStartTimer={onStartTimer}
          onExportIcs={NOOP}
          onOpenCancelUrl={NOOP}
          onToggleCanceled={NOOP}
          onToggleCompleted={onToggleCompleted}
        />
      </Animated.View>
    </View>
  );
}

export const SwipeableTaskCard = React.memo(SwipeableTaskCardComponent);

const styles = StyleSheet.create({
  wrapper: {
    position: "relative",
    marginBottom: 8,
    borderRadius: 16,
    overflow: "hidden",
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
  },
  backdropDone: {
    backgroundColor: COLORS.doneGreen,
    justifyContent: "flex-start",
  },
  backdropUndo: {
    backgroundColor: COLORS.primary,
    justifyContent: "flex-end",
  },
  actionLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  actionText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
});
