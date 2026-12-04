import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ConfirmModal, type ConfirmModalTone } from "../components/ConfirmModal";
import { ToastBanner, type ToastState } from "../components/ToastBanner";
import type { RootStackParamList } from "../navigation/types";
import {
  getNotificationPermissionGranted,
  requestNotificationPermission,
} from "../services/notificationService";
import {
  getOrCreateDeviceId,
  getVisionKeys,
  saveVisionKeys,
  setTutorialCompleted,
} from "../services/secureStorage";
import {
  checkForOtaUpdate,
  downloadAndApplyOtaUpdate,
} from "../services/updateService";

type Props = NativeStackScreenProps<RootStackParamList, "Settings">;

export function SettingsScreen({ navigation }: Props): React.JSX.Element {
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);

  const [geminiKey, setGeminiKey] = useState<string>("");
  const [openaiKey, setOpenaiKey] = useState<string>("");
  const [openrouterKey, setOpenrouterKey] = useState<string>("");
  const [showKeys, setShowKeys] = useState<boolean>(false);

  const [deviceId, setDeviceId] = useState<string>("");
  const [notifGranted, setNotifGranted] = useState<boolean>(false);
  const [dialog, setDialog] = useState<{
    title: string;
    message: string;
    tone: ConfirmModalTone;
    confirmLabel: string;
    cancelLabel: string | null;
    onConfirm: () => void;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [keys, devId, granted] = await Promise.all([
        getVisionKeys(),
        getOrCreateDeviceId(),
        getNotificationPermissionGranted(),
      ]);
      if (!active) {
        return;
      }
      setGeminiKey(keys.geminiKey ?? "");
      setOpenaiKey(keys.openaiKey ?? "");
      setOpenrouterKey(keys.openrouterKey ?? "");
      setDeviceId(devId);
      setNotifGranted(granted);
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const performSaveKeys = async () => {
    setSaving(true);
    setDialog(null);
    try {
      await saveVisionKeys({
        geminiKey: geminiKey.trim() || null,
        openaiKey: openaiKey.trim() || null,
        openrouterKey: openrouterKey.trim() || null,
      });
      navigation.goBack();
    } catch (err) {
      setDialog({
        title: "Save Failed",
        message: err instanceof Error ? err.message : "Could not save settings.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    setDialog({
      title: "Save API Keys?",
      message: "Store these keys securely in Android Keystore for on-device AI extraction?",
      tone: "primary",
      confirmLabel: "Save Keys",
      cancelLabel: "Cancel",
      onConfirm: () => void performSaveKeys(),
    });
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForOtaUpdate();
      if (!result.supported) {
        setDialog({
          title: "Updates Info",
          message: "OTA updates are checked automatically in standalone .apk builds.",
          tone: "info",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
      if (result.error) {
        setDialog({
          title: "Update Check Failed",
          message: result.error,
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
      if (!result.isAvailable) {
        setToast({
          message: "You are already on the latest version of Before48.",
          icon: "checkmark-circle",
        });
        return;
      }
      const notesSummary =
        result.info && result.info.releaseNotes.length > 0
          ? `\n\nWhat's new${result.info.releaseLabel ? ` (${result.info.releaseLabel})` : ""}:\n• ${result.info.releaseNotes.join("\n• ")}`
          : "";
      setDialog({
        title: result.info?.releaseLabel
          ? `Update Available (${result.info.releaseLabel})`
          : "Update Available",
        message: `A newer version of Before48 is ready. Download and restart now?${notesSummary}`,
        tone: "primary",
        confirmLabel: "Update Now",
        cancelLabel: "Later",
        onConfirm: () => {
          setDialog(null);
          void downloadAndApplyOtaUpdate().catch((err) => {
            setDialog({
              title: "Update Failed",
              message: err instanceof Error ? err.message : "Could not download update.",
              tone: "warning",
              confirmLabel: "OK",
              cancelLabel: null,
              onConfirm: () => setDialog(null),
            });
          });
        },
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotifGranted(granted);
    if (granted) {
      setToast({ message: "Notifications enabled!", icon: "notifications" });
    } else {
      setDialog({
        title: "Permission Denied",
        message:
          "Enable notifications for Before48 in Android system settings to receive Kill Switch, Event, and Daily Task alerts.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    }
  };

  const handleReplayTutorial = () => {
    setDialog({
      title: "Replay App Tutorial?",
      message: "Return to the home screen and start the guided walkthrough from Step 1?",
      tone: "info",
      confirmLabel: "Start Tutorial",
      cancelLabel: "Cancel",
      onConfirm: () => {
        setDialog(null);
        void (async () => {
          await setTutorialCompleted(false);
          navigation.goBack();
        })();
      },
    });
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#93B1A6" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 80}
      >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Vision API Keys (BYOK)</Text>
          <Pressable onPress={() => setShowKeys((prev) => !prev)}>
            <Text style={styles.toggleLink}>{showKeys ? "Hide Keys" : "Show Keys"}</Text>
          </Pressable>
        </View>
        <Text style={styles.helperText}>
          Optional — only needed if you want AI to read your screenshots or camera photos. Prefer
          not to use AI? Leave these blank and use Manual Entry for Events, Tasks, .ics export, and
          48h Kill Switch alerts. Keys stay strictly in Android Keystore and failover in order: 1.
          Gemini → 2. OpenAI → 3. OpenRouter.
        </Text>

        <Text style={styles.label}>1. Gemini API Key</Text>
        <TextInput
          style={styles.input}
          value={geminiKey}
          onChangeText={setGeminiKey}
          placeholder="AIza..."
          placeholderTextColor="#6F9488"
          secureTextEntry={!showKeys}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>2. OpenAI API Key</Text>
        <TextInput
          style={styles.input}
          value={openaiKey}
          onChangeText={setOpenaiKey}
          placeholder="sk-..."
          placeholderTextColor="#6F9488"
          secureTextEntry={!showKeys}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>3. OpenRouter API Key</Text>
        <TextInput
          style={styles.input}
          value={openrouterKey}
          onChangeText={setOpenrouterKey}
          placeholder="sk-or-..."
          placeholderTextColor="#6F9488"
          secureTextEntry={!showKeys}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <View style={styles.rowActions}>
          <Pressable
            style={[styles.primaryBtn, saving && styles.btnDisabled]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.primaryBtnText}>{saving ? "Saving..." : "Save API Keys"}</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Standalone Mode & App Updates</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Storage: 100% On-Device (SQLite) — no backend server required.
          </Text>
          <Pressable
            style={[styles.secondaryBtn, checkingUpdate && styles.btnDisabled]}
            onPress={() => void handleCheckUpdate()}
            disabled={checkingUpdate}
          >
            <Text style={styles.secondaryBtnText}>
              {checkingUpdate ? "Checking..." : "Check for App Updates"}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Alerts &amp; Reminders</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Notification Permission: {notifGranted ? "Granted" : "Not Granted"}
          </Text>
          <Text style={styles.helperText}>
            Includes customizable Kill Switch alerts (48h default), 3-day Event reminders, and a
            6:00 PM summary reminder (6h before midnight reset) for incomplete Daily Tasks.
          </Text>
          {!notifGranted ? (
            <Pressable style={styles.enableBtn} onPress={() => void handleEnableNotifications()}>
              <Text style={styles.enableBtnText}>Enable Notifications</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>App Walkthrough</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Need a refresher on API keys, manual mode, swipe gestures, or alerts?
          </Text>
          <Pressable style={styles.enableBtn} onPress={handleReplayTutorial}>
            <Text style={styles.enableBtnText}>Replay App Tutorial</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Device Scope ID</Text>
        <Text style={styles.deviceIdText} selectable>
          {deviceId}
        </Text>
      </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message ?? ""}
        tone={dialog?.tone ?? "primary"}
        confirmLabel={dialog?.confirmLabel ?? "Confirm"}
        cancelLabel={dialog ? dialog.cancelLabel : "Cancel"}
        loading={saving}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={() => {
          if (!saving) {
            setDialog(null);
          }
        }}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} bottomOffset={24} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#040D12",
  },
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#040D12",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#F0F7F4",
    marginTop: 14,
    marginBottom: 4,
  },
  toggleLink: {
    color: "#93B1A6",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
  },
  helperText: {
    fontSize: 12,
    color: "#93B1A6",
    lineHeight: 18,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#93B1A6",
    marginTop: 8,
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#F0F7F4",
  },
  rowActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: "#5C8374",
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#5C8374",
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryBtnText: {
    color: "#F0F7F4",
    fontSize: 14,
    fontWeight: "700",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  infoBox: {
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  infoText: {
    fontSize: 13,
    color: "#F0F7F4",
    fontWeight: "600",
  },
  enableBtn: {
    backgroundColor: "#5C8374",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  enableBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  deviceIdText: {
    fontSize: 12,
    color: "#93B1A6",
    backgroundColor: "#183D3D",
    borderWidth: 1,
    borderColor: "#2A5858",
    padding: 10,
    borderRadius: 8,
  },
});
