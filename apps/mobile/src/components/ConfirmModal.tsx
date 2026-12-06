import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";

export type ConfirmModalTone = "primary" | "destructive" | "warning" | "info";

export interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  tone?: ConfirmModalTone;
  icon?: keyof typeof Ionicons.glyphMap;
  confirmLabel?: string;
  cancelLabel?: string | null;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

function getToneVisuals(tone: ConfirmModalTone): {
  defaultIcon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  iconBg: string;
  confirmBg: string;
} {
  if (tone === "destructive") {
    return {
      defaultIcon: "trash-outline",
      iconColor: "#FDA4AF",
      iconBg: "#4C0519",
      confirmBg: "#E11D48",
    };
  }
  if (tone === "warning") {
    return {
      defaultIcon: "warning-outline",
      iconColor: "#FCD34D",
      iconBg: "#452A0A",
      confirmBg: "#D97706",
    };
  }
  if (tone === "info") {
    return {
      defaultIcon: "information-circle-outline",
      iconColor: COLORS.accent,
      iconBg: COLORS.surfaceDeep,
      confirmBg: COLORS.primary,
    };
  }
  return {
    defaultIcon: "checkmark-circle-outline",
    iconColor: COLORS.accent,
    iconBg: COLORS.surfaceDeep,
    confirmBg: COLORS.primary,
  };
}

export function ConfirmModal({
  visible,
  title,
  message,
  tone = "primary",
  icon,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps): React.JSX.Element {
  const visuals = getToneVisuals(tone);
  const iconName = icon ?? visuals.defaultIcon;

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <Pressable
        style={styles.backdrop}
        onPress={loading ? undefined : onCancel}
      >
        <Pressable style={styles.card} onPress={() => undefined}>
          <View style={[styles.iconWrap, { backgroundColor: visuals.iconBg }]}>
            <Ionicons name={iconName} size={24} color={visuals.iconColor} />
          </View>

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.actionsRow}>
            {cancelLabel !== null ? (
              <Pressable
                style={[styles.cancelBtn, loading && styles.btnDisabled]}
                onPress={onCancel}
                disabled={loading}
              >
                <Text
                  style={styles.cancelText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {cancelLabel}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                styles.confirmBtn,
                { backgroundColor: visuals.confirmBg },
                loading && styles.btnDisabled,
              ]}
              onPress={onConfirm}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Text
                  style={styles.confirmText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {confirmLabel}
                </Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(4, 13, 18, 0.80)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 22,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  iconWrap: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  message: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 8,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  confirmBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
