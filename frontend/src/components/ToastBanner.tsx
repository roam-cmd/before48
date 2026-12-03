import { Ionicons } from "@expo/vector-icons";
import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";

export interface ToastState {
  message: string;
  icon?: keyof typeof Ionicons.glyphMap;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastBannerProps {
  toast: ToastState | null;
  onDismiss: () => void;
  bottomOffset?: number;
}

export function ToastBanner({
  toast,
  onDismiss,
  bottomOffset = 84,
}: ToastBannerProps): React.JSX.Element | null {
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(onDismiss, toast.onAction ? 4200 : 2800);
    return () => clearTimeout(timer);
  }, [onDismiss, toast]);

  if (!toast) {
    return null;
  }

  return (
    <View style={[styles.wrap, { bottom: bottomOffset }]} pointerEvents="box-none">
      <View style={styles.pill}>
        <Ionicons
          name={toast.icon ?? "checkmark-circle"}
          size={17}
          color={COLORS.accent}
        />
        <Text style={styles.message} numberOfLines={2}>
          {toast.message}
        </Text>
        {toast.actionLabel && toast.onAction ? (
          <Pressable
            style={styles.actionBtn}
            onPress={() => {
              const fn = toast.onAction;
              onDismiss();
              fn?.();
            }}
          >
            <Text style={styles.actionText}>{toast.actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
    zIndex: 40,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    width: "100%",
    maxWidth: 420,
  },
  message: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  actionBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  actionText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "800",
  },
});
