import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";

interface UpdatePromptModalProps {
  visible: boolean;
  downloading: boolean;
  errorMessage: string | null;
  onUpdateNow: () => void;
  onDismiss: () => void;
}

export function UpdatePromptModal({
  visible,
  downloading,
  errorMessage,
  onUpdateNow,
  onDismiss,
}: UpdatePromptModalProps): React.JSX.Element {
  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="cloud-download-outline" size={24} color={COLORS.accent} />
          </View>
          <Text style={styles.title}>Update Available</Text>
          <Text style={styles.body}>
            A new version of Before48 is ready to install. Your saved events, tasks, screenshots,
            and API keys will stay completely intact.
          </Text>
          {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

          <View style={styles.actions}>
            <Pressable style={styles.laterBtn} onPress={onDismiss} disabled={downloading}>
              <Text style={styles.laterText}>Later</Text>
            </Pressable>
            <Pressable
              style={[styles.updateBtn, downloading && styles.btnDisabled]}
              onPress={onUpdateNow}
              disabled={downloading}
            >
              {downloading ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Text style={styles.updateText}>Update Now</Text>
              )}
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
    backgroundColor: "rgba(4, 13, 18, 0.84)",
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: "800",
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  errorText: {
    color: COLORS.errorText,
    fontSize: 12,
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 6,
  },
  laterBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  laterText: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: "700",
  },
  updateBtn: {
    flex: 1.4,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  updateText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
  },
  btnDisabled: {
    opacity: 0.7,
  },
});
