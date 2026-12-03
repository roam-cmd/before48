import { Ionicons } from "@expo/vector-icons";
import React from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { UpdateInfo } from "../services/updateService";
import { COLORS } from "../theme/colors";

interface UpdatePromptModalProps {
  visible: boolean;
  info?: UpdateInfo | null;
  downloading: boolean;
  errorMessage: string | null;
  onUpdateNow: () => void;
  onDismiss: () => void;
}

function formatPublishedDate(iso: string | null | undefined): string | null {
  if (!iso) {
    return null;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return null;
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function UpdatePromptModal({
  visible,
  info,
  downloading,
  errorMessage,
  onUpdateNow,
  onDismiss,
}: UpdatePromptModalProps): React.JSX.Element {
  const dateLabel = formatPublishedDate(info?.publishedAt);
  const metaPill = [info?.releaseLabel, dateLabel].filter(Boolean).join(" · ");
  const notes = info?.releaseNotes ?? [];

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="cloud-download-outline" size={24} color={COLORS.accent} />
          </View>
          <Text style={styles.title}>Update Available</Text>
          {metaPill ? (
            <View style={styles.metaPill}>
              <Text style={styles.metaPillText}>{metaPill}</Text>
            </View>
          ) : null}

          {notes.length > 0 ? (
            <View style={styles.notesBox}>
              <Text style={styles.notesHeading}>What&apos;s New</Text>
              <ScrollView style={styles.notesScroll} nestedScrollEnabled>
                {notes.map((line, idx) => (
                  <View key={`${idx}-${line.slice(0, 12)}`} style={styles.noteRow}>
                    <View style={styles.bulletDot} />
                    <Text style={styles.noteText}>{line}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}

          <Text style={styles.body}>
            Your saved events, tasks, screenshots, and API keys will stay completely intact.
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
  metaPill: {
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  metaPillText: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: "700",
  },
  notesBox: {
    width: "100%",
    backgroundColor: COLORS.surfaceDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  notesHeading: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  notesScroll: {
    maxHeight: 150,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 5,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
    marginTop: 6,
  },
  noteText: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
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
    marginTop: 4,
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
