import { Ionicons } from "@expo/vector-icons";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  listDeletedItems,
  restoreItem,
  restoreItemsBulk,
} from "../api/client";
import { ConfirmModal, type ConfirmModalTone } from "../components/ConfirmModal";
import { ToastBanner, type ToastState } from "../components/ToastBanner";
import type { RootStackParamList } from "../navigation/types";
import {
  exportOfflineBackup,
  importOfflineBackup,
} from "../services/backupService";
import type { DeletedItemRecord } from "../services/localDb";
import {
  testVisionApiKeys,
  type VisionKeyTestResult,
} from "../services/localVisionService";
import {
  getNotificationPermissionGranted,
  requestNotificationPermission,
} from "../services/notificationService";
import {
  type CloudAuthSession,
  getCloudAuthSession,
  getEnvApiBaseUrl,
  getOrCreateDeviceId,
  getVisionKeys,
  saveVisionKeys,
  setTutorialCompleted,
} from "../services/secureStorage";
import {
  confirmPasswordReset,
  loginCloudAccount,
  logoutCloudAccount,
  registerCloudAccount,
  requestPasswordResetOtp,
  resendCloudVerificationOtp,
  syncCloudNow,
  verifyCloudEmailOtp,
} from "../services/syncService";
import {
  checkForOtaUpdate,
  downloadAndApplyOtaUpdate,
} from "../services/updateService";
import { formatDateTime12h } from "../utils/dateUtils";
import { evaluatePasswordStrength } from "../utils/passwordUtils";

type Props = NativeStackScreenProps<RootStackParamList, "Settings">;

export function SettingsScreen({ navigation }: Props): React.JSX.Element {
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);

  const [geminiKey, setGeminiKey] = useState<string>("");
  const [openaiKey, setOpenaiKey] = useState<string>("");
  const [openrouterKey, setOpenrouterKey] = useState<string>("");
  const [savedKeysSnapshot, setSavedKeysSnapshot] = useState<{
    gemini: string;
    openai: string;
    openrouter: string;
  }>({ gemini: "", openai: "", openrouter: "" });
  const [showKeys, setShowKeys] = useState<boolean>(false);
  const [testingKeys, setTestingKeys] = useState<boolean>(false);
  const [keyTestResults, setKeyTestResults] = useState<VisionKeyTestResult[]>([]);
  const allowLeaveRef = useRef<boolean>(false);

  const [deviceId, setDeviceId] = useState<string>("");
  const [notifGranted, setNotifGranted] = useState<boolean>(false);
  const [cloudSession, setCloudSession] = useState<CloudAuthSession | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [syncServerUrl, setSyncServerUrl] = useState<string>(() => getEnvApiBaseUrl());
  const [showCustomServer, setShowCustomServer] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState<string>("");
  const [authPassword, setAuthPassword] = useState<string>("");
  const [authConfirmPassword, setAuthConfirmPassword] = useState<string>("");
  const [showAuthPassword, setShowAuthPassword] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState<string>("");
  const [resendingOtp, setResendingOtp] = useState<boolean>(false);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [resetMode, setResetMode] = useState<"none" | "request" | "confirm">("none");
  const [resetCode, setResetCode] = useState<string>("");
  const [resetNewPassword, setResetNewPassword] = useState<string>("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState<string>("");
  const [resettingBusy, setResettingBusy] = useState<boolean>(false);
  const [exportingBackup, setExportingBackup] = useState<boolean>(false);
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [importJsonText, setImportJsonText] = useState<string>("");
  const [importingBackup, setImportingBackup] = useState<boolean>(false);
  const [syncingNow, setSyncingNow] = useState<boolean>(false);
  const [deletedItems, setDeletedItems] = useState<DeletedItemRecord[]>([]);
  const [showDeletedList, setShowDeletedList] = useState<boolean>(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState<boolean>(false);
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
      const [keys, devId, granted, existingSession, deletedList] = await Promise.all([
        getVisionKeys(),
        getOrCreateDeviceId(),
        getNotificationPermissionGranted(),
        getCloudAuthSession(),
        listDeletedItems(),
      ]);
      if (!active) {
        return;
      }
      const loadedGemini = keys.geminiKey ?? "";
      const loadedOpenai = keys.openaiKey ?? "";
      const loadedOpenrouter = keys.openrouterKey ?? "";
      setGeminiKey(loadedGemini);
      setOpenaiKey(loadedOpenai);
      setOpenrouterKey(loadedOpenrouter);
      setSavedKeysSnapshot({
        gemini: loadedGemini,
        openai: loadedOpenai,
        openrouter: loadedOpenrouter,
      });
      setDeviceId(devId);
      setNotifGranted(granted);
      setCloudSession(existingSession);
      setDeletedItems(deletedList);
      if (existingSession?.serverUrl) {
        setSyncServerUrl(existingSession.serverUrl);
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const isDirtyKeys = useMemo(
    () =>
      geminiKey.trim() !== savedKeysSnapshot.gemini.trim() ||
      openaiKey.trim() !== savedKeysSnapshot.openai.trim() ||
      openrouterKey.trim() !== savedKeysSnapshot.openrouter.trim(),
    [geminiKey, openaiKey, openrouterKey, savedKeysSnapshot],
  );

  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (e) => {
      if (allowLeaveRef.current || !isDirtyKeys || saving) {
        return;
      }
      e.preventDefault();
      setDialog({
        title: "Discard Unsaved Changes?",
        message: "You have unsaved API key edits. Leave without saving?",
        tone: "warning",
        confirmLabel: "Discard",
        cancelLabel: "Keep Editing",
        onConfirm: () => {
          setDialog(null);
          allowLeaveRef.current = true;
          navigation.dispatch(e.data.action);
        },
      });
    });
    return unsubscribe;
  }, [isDirtyKeys, navigation, saving]);

  const handleTestKeys = async () => {
    const g = geminiKey.trim();
    const o = openaiKey.trim();
    const r = openrouterKey.trim();
    if (!g && !o && !r) {
      setDialog({
        title: "No API Key Entered",
        message: "Enter at least one Gemini, OpenAI, or OpenRouter API key to test and detect models.",
        tone: "info",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    setTestingKeys(true);
    setKeyTestResults([]);
    try {
      const results = await testVisionApiKeys({
        geminiKey: g || null,
        openaiKey: o || null,
        openrouterKey: r || null,
      });
      setKeyTestResults(results);
      const passed = results.filter((entry) => entry.ok).length;
      setToast({
        message:
          passed === results.length
            ? `All ${passed} key${passed === 1 ? "" : "s"} verified & models detected!`
            : `${passed}/${results.length} keys verified.`,
        icon: passed === results.length ? "checkmark-circle" : "alert-circle",
      });
    } finally {
      setTestingKeys(false);
    }
  };

  const performSaveKeys = async () => {
    setSaving(true);
    setDialog(null);
    try {
      const nextGemini = geminiKey.trim();
      const nextOpenai = openaiKey.trim();
      const nextOpenrouter = openrouterKey.trim();
      await saveVisionKeys({
        geminiKey: nextGemini || null,
        openaiKey: nextOpenai || null,
        openrouterKey: nextOpenrouter || null,
      });
      setSavedKeysSnapshot({
        gemini: nextGemini,
        openai: nextOpenai,
        openrouter: nextOpenrouter,
      });
      allowLeaveRef.current = true;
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

  const handleCloudAuthSubmit = async () => {
    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setDialog({
        title: "Invalid Email",
        message: "Please enter a valid email address.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    if (authMode === "register") {
      const pwCheck = evaluatePasswordStrength(authPassword);
      if (!pwCheck.isValid) {
        setDialog({
          title: "Weak Password",
          message: `Password must include ${pwCheck.missingRequirements.join(", ")}.`,
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
      if (authPassword !== authConfirmPassword) {
        setDialog({
          title: "Passwords Don't Match",
          message: "Please make sure your password and confirm password match.",
          tone: "warning",
          confirmLabel: "OK",
          cancelLabel: null,
          onConfirm: () => setDialog(null),
        });
        return;
      }
    } else if (authPassword.length < 8) {
      setDialog({
        title: "Password Too Short",
        message: "Password must be at least 8 characters.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }

    setAuthBusy(true);
    try {
      const result =
        authMode === "register"
          ? await registerCloudAccount(syncServerUrl, trimmedEmail, authPassword)
          : await loginCloudAccount(syncServerUrl, trimmedEmail, authPassword);
      if (result.status === "verification_required") {
        setPendingVerificationEmail(result.email);
        setOtpCode("");
        setResendCooldown(60);
        setToast({
          message: result.message,
          icon: "mail-outline",
        });
        return;
      }
      setCloudSession(result.session);
      setAuthPassword("");
      setAuthConfirmPassword("");
      setToast({
        message: `Signed in & synced ${result.syncedItems} ${result.syncedItems === 1 ? "item" : "items"}!`,
        icon: "cloud-done-outline",
      });
    } catch (err) {
      setDialog({
        title: authMode === "register" ? "Sign Up Failed" : "Sign In Failed",
        message: err instanceof Error ? err.message : "Could not authenticate.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!pendingVerificationEmail) {
      return;
    }
    const cleaned = otpCode.replace(/\D/g, "");
    if (cleaned.length !== 6) {
      setDialog({
        title: "Invalid Code",
        message: "Enter the 6-digit verification code from your email.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    setAuthBusy(true);
    try {
      const result = await verifyCloudEmailOtp(syncServerUrl, pendingVerificationEmail, cleaned);
      setCloudSession(result.session);
      setPendingVerificationEmail(null);
      setOtpCode("");
      setAuthPassword("");
      setAuthConfirmPassword("");
      setToast({
        message: `Email verified & synced ${result.syncedItems} ${result.syncedItems === 1 ? "item" : "items"}!`,
        icon: "cloud-done-outline",
      });
    } catch (err) {
      setDialog({
        title: "Verification Failed",
        message: err instanceof Error ? err.message : "Could not verify email code.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (!pendingVerificationEmail || resendCooldown > 0) {
      return;
    }
    setResendingOtp(true);
    try {
      const res = await resendCloudVerificationOtp(syncServerUrl, pendingVerificationEmail);
      setResendCooldown(60);
      setToast({
        message: res.message,
        icon: "mail-outline",
      });
    } catch (err) {
      setDialog({
        title: "Resend Failed",
        message: err instanceof Error ? err.message : "Could not resend verification code.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setResendingOtp(false);
    }
  };

  const handleRequestResetOtp = async () => {
    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setDialog({
        title: "Invalid Email",
        message: "Enter the email address for your Cloud Sync account.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    setResettingBusy(true);
    try {
      const res = await requestPasswordResetOtp(syncServerUrl, trimmedEmail);
      setResetMode("confirm");
      setResetCode("");
      setResendCooldown(60);
      setToast({ message: res.message, icon: "mail-outline" });
    } catch (err) {
      setDialog({
        title: "Reset Code Failed",
        message: err instanceof Error ? err.message : "Could not send password reset code.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setResettingBusy(false);
    }
  };

  const handleConfirmResetPassword = async () => {
    const cleanedCode = resetCode.replace(/\D/g, "");
    if (cleanedCode.length !== 6) {
      setDialog({
        title: "Invalid Code",
        message: "Enter the 6-digit password reset code from your email.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    const pwCheck = evaluatePasswordStrength(resetNewPassword);
    if (!pwCheck.isValid) {
      setDialog({
        title: "Weak Password",
        message: `Password must include ${pwCheck.missingRequirements.join(", ")}.`,
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setDialog({
        title: "Passwords Don't Match",
        message: "Please make sure your new password and confirmation match.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    setResettingBusy(true);
    try {
      const result = await confirmPasswordReset(
        syncServerUrl,
        authEmail.trim(),
        cleanedCode,
        resetNewPassword,
      );
      setCloudSession(result.session);
      setResetMode("none");
      setResetCode("");
      setResetNewPassword("");
      setResetConfirmPassword("");
      setAuthPassword("");
      setToast({
        message: `Password reset & synced ${result.syncedItems} ${result.syncedItems === 1 ? "item" : "items"}!`,
        icon: "checkmark-circle",
      });
    } catch (err) {
      setDialog({
        title: "Reset Failed",
        message: err instanceof Error ? err.message : "Could not reset password.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setResettingBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    try {
      const res = await exportOfflineBackup();
      setToast({
        message: `Exported ${res.itemCount} items & ${res.completionCount} logs.`,
        icon: "download-outline",
      });
    } catch (err) {
      setDialog({
        title: "Export Failed",
        message: err instanceof Error ? err.message : "Could not export backup.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleImportBackup = async () => {
    if (!importJsonText.trim()) {
      setDialog({
        title: "Empty Backup",
        message: "Paste the JSON contents of your Before48 backup file first.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
      return;
    }
    setImportingBackup(true);
    try {
      const res = await importOfflineBackup(importJsonText);
      const refreshedDeleted = await listDeletedItems();
      setDeletedItems(refreshedDeleted);
      setImportModalOpen(false);
      setImportJsonText("");
      setToast({
        message: `Imported ${res.itemCount} items & ${res.completionCount} logs!`,
        icon: "checkmark-circle",
      });
    } catch (err) {
      setDialog({
        title: "Import Failed",
        message: err instanceof Error ? err.message : "Could not import backup.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setImportingBackup(false);
    }
  };

  const handleManualSync = async () => {
    setSyncingNow(true);
    try {
      const res = await syncCloudNow();
      const updated = await getCloudAuthSession();
      setCloudSession(updated);
      if (res.synced) {
        setToast({
          message: `Synced ${res.itemCount} ${res.itemCount === 1 ? "item" : "items"} across devices.`,
          icon: "cloud-done-outline",
        });
      }
    } catch (err) {
      const updated = await getCloudAuthSession();
      setCloudSession(updated);
      setDialog({
        title: "Sync Failed",
        message: err instanceof Error ? err.message : "Could not sync right now.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setSyncingNow(false);
    }
  };

  const handleCloudSignOut = () => {
    setDialog({
      title: "Sign Out of Cloud Sync?",
      message: "Your local events, tasks, and API keys will remain safely on this phone.",
      tone: "warning",
      confirmLabel: "Sign Out",
      cancelLabel: "Cancel",
      onConfirm: () => {
        setDialog(null);
        void logoutCloudAccount().then(() => {
          setCloudSession(null);
          setToast({ message: "Signed out — running in local-only mode.", icon: "cloud-offline-outline" });
        });
      },
    });
  };

  const handleRestoreOne = async (entry: DeletedItemRecord) => {
    setRestoringId(entry.id);
    try {
      await restoreItem(entry.id);
      setDeletedItems((prev) => prev.filter((item) => item.id !== entry.id));
      setToast({
        message: `Restored "${entry.title}"`,
        icon: "refresh-circle",
      });
    } catch (err) {
      setDialog({
        title: "Restore Failed",
        message: err instanceof Error ? err.message : "Could not restore item.",
        tone: "warning",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => setDialog(null),
      });
    } finally {
      setRestoringId(null);
    }
  };

  const handleRestoreAll = () => {
    if (deletedItems.length === 0) {
      return;
    }
    const count = deletedItems.length;
    setDialog({
      title: `Restore All ${count} Item${count === 1 ? "" : "s"}?`,
      message: "All deleted tasks, events, and bills will return to your active lists and sync to cloud.",
      tone: "primary",
      confirmLabel: "Restore All",
      cancelLabel: "Cancel",
      onConfirm: () => {
        setDialog(null);
        setRestoringAll(true);
        void (async () => {
          try {
            const ids = deletedItems.map((entry) => entry.id);
            await restoreItemsBulk(ids);
            setDeletedItems([]);
            setShowDeletedList(false);
            setToast({
              message: `Restored ${ids.length} item${ids.length === 1 ? "" : "s"}!`,
              icon: "refresh-circle",
            });
          } catch (err) {
            setDialog({
              title: "Restore Failed",
              message: err instanceof Error ? err.message : "Could not restore deleted items.",
              tone: "warning",
              confirmLabel: "OK",
              cancelLabel: null,
              onConfirm: () => setDialog(null),
            });
          } finally {
            setRestoringAll(false);
          }
        })();
      },
    });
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
        <ActivityIndicator size="large" color="#E1DCC9" />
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
          placeholderTextColor="#9C8F7A"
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
          placeholderTextColor="#9C8F7A"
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
          placeholderTextColor="#9C8F7A"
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
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              {saving ? "Saving..." : "Save API Keys"}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.secondaryBtn, testingKeys && styles.btnDisabled]}
            onPress={() => void handleTestKeys()}
            disabled={testingKeys}
          >
            <View style={styles.testBtnInner}>
              {testingKeys ? (
                <ActivityIndicator size="small" color="#F5F2E8" />
              ) : (
                <Ionicons name="flask-outline" size={16} color="#F5F2E8" />
              )}
              <Text
                style={styles.secondaryBtnText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {testingKeys ? "Testing Keys & Detecting Models..." : "Test Keys & Detect Models"}
              </Text>
            </View>
          </Pressable>
        </View>

        {keyTestResults.length > 0 ? (
          <View style={styles.testResultsWrap}>
            {keyTestResults.map((res) => (
              <View
                key={res.provider}
                style={[
                  styles.testResultRow,
                  res.ok ? styles.testResultOk : styles.testResultFail,
                ]}
              >
                <Ionicons
                  name={res.ok ? "checkmark-circle" : "close-circle"}
                  size={18}
                  color={res.ok ? "#6EE7B7" : "#FDA4AF"}
                />
                <View style={styles.testResultTextCol}>
                  <Text style={styles.testResultTitle}>
                    {res.label} · {res.ok ? "Valid" : "Failed"}
                  </Text>
                  {res.detectedModel ? (
                    <Text style={styles.testResultModel}>Model: {res.detectedModel}</Text>
                  ) : null}
                  <Text style={styles.testResultMsg}>{res.message}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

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

        <Text style={styles.sectionTitle}>Cloud Account &amp; Multi-Device Sync (Optional)</Text>
        <View style={styles.infoBox}>
          {cloudSession ? (
            <>
              <Text style={styles.infoText}>Signed in as {cloudSession.email}</Text>
              <Text style={styles.helperText}>
                Server: {cloudSession.serverUrl}
                {"\n"}
                Last synced:{" "}
                {cloudSession.lastSyncedAt
                  ? formatDateTime12h(new Date(cloudSession.lastSyncedAt))
                  : "Never"}
                {"\n"}
                Your AI API keys stay strictly on this phone and are never synced.
              </Text>
              <View style={styles.cloudActionRow}>
                <Pressable
                  style={[styles.primaryBtn, styles.flexBtn, syncingNow && styles.btnDisabled]}
                  onPress={() => void handleManualSync()}
                  disabled={syncingNow}
                >
                  <Text
                    style={styles.primaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {syncingNow ? "Syncing..." : "Sync Now"}
                  </Text>
                </Pressable>
                <Pressable style={[styles.secondaryBtn, styles.flexBtn]} onPress={handleCloudSignOut}>
                  <Text
                    style={styles.secondaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    Sign Out
                  </Text>
                </Pressable>
              </View>
            </>
          ) : pendingVerificationEmail ? (
            <>
              <Text style={styles.infoText}>Verify your email</Text>
              <Text style={styles.helperText}>
                Enter the 6-digit code sent to {pendingVerificationEmail}. Check Spam if you
                don&apos;t see it within a minute.
              </Text>
              <Text style={styles.label}>6-Digit Verification Code</Text>
              <TextInput
                style={[styles.input, styles.otpInput]}
                value={otpCode}
                onChangeText={(text) => setOtpCode(text.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                placeholderTextColor="#9C8F7A"
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
              />
              <View style={styles.cloudActionRow}>
                <Pressable
                  style={[styles.primaryBtn, styles.flexBtn, authBusy && styles.btnDisabled]}
                  onPress={() => void handleVerifyOtp()}
                  disabled={authBusy}
                >
                  <Text
                    style={styles.primaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {authBusy ? "Verifying..." : "Verify & Sync"}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.secondaryBtn,
                    styles.flexBtn,
                    (resendingOtp || resendCooldown > 0) && styles.btnDisabled,
                  ]}
                  onPress={() => void handleResendOtp()}
                  disabled={resendingOtp || resendCooldown > 0}
                >
                  <Text
                    style={styles.secondaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {resendingOtp
                      ? "Sending..."
                      : resendCooldown > 0
                        ? `Resend (${resendCooldown}s)`
                        : "Resend Code"}
                  </Text>
                </Pressable>
              </View>
              <Pressable
                style={styles.advancedToggleBtn}
                onPress={() => {
                  setPendingVerificationEmail(null);
                  setOtpCode("");
                }}
              >
                <Text style={styles.advancedToggleText}>← Back / Change Email</Text>
              </Pressable>
            </>
          ) : resetMode !== "none" ? (
            <>
              <Text style={styles.infoText}>Reset Password</Text>
              {resetMode === "request" ? (
                <>
                  <Text style={styles.helperText}>
                    Enter your Cloud Sync email. We&apos;ll send a 6-digit reset code via Brevo.
                  </Text>
                  <Text style={styles.label}>Email</Text>
                  <TextInput
                    style={styles.input}
                    value={authEmail}
                    onChangeText={setAuthEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#9C8F7A"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                  />
                  <Pressable
                    style={[styles.enableBtn, resettingBusy && styles.btnDisabled]}
                    onPress={() => void handleRequestResetOtp()}
                    disabled={resettingBusy}
                  >
                    <Text style={styles.enableBtnText}>
                      {resettingBusy ? "Sending Code..." : "Send Reset Code"}
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.helperText}>
                    Enter the 6-digit code sent to {authEmail.trim()} and choose a new password.
                  </Text>
                  <Text style={styles.label}>6-Digit Reset Code</Text>
                  <TextInput
                    style={[styles.input, styles.otpInput]}
                    value={resetCode}
                    onChangeText={(text) => setResetCode(text.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    placeholderTextColor="#9C8F7A"
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                  <View style={styles.passwordLabelRow}>
                    <Text style={styles.label}>New Password</Text>
                    <Pressable onPress={() => setShowAuthPassword((prev) => !prev)}>
                      <Text style={styles.passwordToggleLink}>
                        {showAuthPassword ? "Hide" : "Show"}
                      </Text>
                    </Pressable>
                  </View>
                  <TextInput
                    style={styles.input}
                    value={resetNewPassword}
                    onChangeText={setResetNewPassword}
                    placeholder="••••••••"
                    placeholderTextColor="#9C8F7A"
                    secureTextEntry={!showAuthPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {(() => {
                    const strength = evaluatePasswordStrength(resetNewPassword);
                    const checks = [
                      { label: "8+ chars", ok: strength.minLength },
                      { label: "Uppercase (A-Z)", ok: strength.hasUpper },
                      { label: "Lowercase (a-z)", ok: strength.hasLower },
                      { label: "Number (0-9)", ok: strength.hasDigit },
                      { label: "Special (!@#...)", ok: strength.hasSpecial },
                    ];
                    return (
                      <View style={styles.pwChecklist}>
                        {checks.map((item) => (
                          <View
                            key={item.label}
                            style={[styles.pwChip, item.ok && styles.pwChipOk]}
                          >
                            <Text style={[styles.pwChipText, item.ok && styles.pwChipTextOk]}>
                              {item.ok ? "✓" : "•"} {item.label}
                            </Text>
                          </View>
                        ))}
                      </View>
                    );
                  })()}
                  <Text style={styles.label}>Confirm New Password</Text>
                  <TextInput
                    style={styles.input}
                    value={resetConfirmPassword}
                    onChangeText={setResetConfirmPassword}
                    placeholder="Re-enter new password"
                    placeholderTextColor="#9C8F7A"
                    secureTextEntry={!showAuthPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <View style={styles.cloudActionRow}>
                    <Pressable
                      style={[
                        styles.primaryBtn,
                        styles.flexBtn,
                        resettingBusy && styles.btnDisabled,
                      ]}
                      onPress={() => void handleConfirmResetPassword()}
                      disabled={resettingBusy}
                    >
                      <Text
                        style={styles.primaryBtnText}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                      >
                        {resettingBusy ? "Resetting..." : "Reset & Sign In"}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.secondaryBtn,
                        styles.flexBtn,
                        (resettingBusy || resendCooldown > 0) && styles.btnDisabled,
                      ]}
                      onPress={() => void handleRequestResetOtp()}
                      disabled={resettingBusy || resendCooldown > 0}
                    >
                      <Text
                        style={styles.secondaryBtnText}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                      >
                        {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : "Resend Code"}
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
              <Pressable
                style={styles.advancedToggleBtn}
                onPress={() => {
                  setResetMode("none");
                  setResetCode("");
                  setResetNewPassword("");
                  setResetConfirmPassword("");
                }}
              >
                <Text style={styles.advancedToggleText}>← Back to Sign In</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.helperText}>
                Optional — Before48 works 100% offline without an account. Sign in to sync Events,
                Tasks, and Progress across devices. AI keys never leave your phone.
              </Text>
              <View style={styles.authModeRow}>
                <Pressable
                  style={[styles.authModePill, authMode === "login" && styles.authModePillActive]}
                  onPress={() => {
                    setAuthMode("login");
                    setAuthConfirmPassword("");
                  }}
                >
                  <Text
                    style={[
                      styles.authModeText,
                      authMode === "login" && styles.authModeTextActive,
                    ]}
                  >
                    Sign In
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.authModePill,
                    authMode === "register" && styles.authModePillActive,
                  ]}
                  onPress={() => setAuthMode("register")}
                >
                  <Text
                    style={[
                      styles.authModeText,
                      authMode === "register" && styles.authModeTextActive,
                    ]}
                  >
                    Create Account
                  </Text>
                </Pressable>
              </View>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={authEmail}
                onChangeText={setAuthEmail}
                placeholder="you@example.com"
                placeholderTextColor="#9C8F7A"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />
              <View style={styles.passwordLabelRow}>
                <Text style={styles.label}>Password</Text>
                <Pressable onPress={() => setShowAuthPassword((prev) => !prev)}>
                  <Text style={styles.passwordToggleLink}>
                    {showAuthPassword ? "Hide" : "Show"}
                  </Text>
                </Pressable>
              </View>
              <TextInput
                style={styles.input}
                value={authPassword}
                onChangeText={setAuthPassword}
                placeholder="••••••••"
                placeholderTextColor="#9C8F7A"
                secureTextEntry={!showAuthPassword}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {authMode === "register" ? (
                <>
                  {(() => {
                    const strength = evaluatePasswordStrength(authPassword);
                    const checks = [
                      { label: "8+ chars", ok: strength.minLength },
                      { label: "Uppercase (A-Z)", ok: strength.hasUpper },
                      { label: "Lowercase (a-z)", ok: strength.hasLower },
                      { label: "Number (0-9)", ok: strength.hasDigit },
                      { label: "Special (!@#...)", ok: strength.hasSpecial },
                    ];
                    return (
                      <View style={styles.pwChecklist}>
                        {checks.map((item) => (
                          <View
                            key={item.label}
                            style={[styles.pwChip, item.ok && styles.pwChipOk]}
                          >
                            <Text style={[styles.pwChipText, item.ok && styles.pwChipTextOk]}>
                              {item.ok ? "✓" : "•"} {item.label}
                            </Text>
                          </View>
                        ))}
                      </View>
                    );
                  })()}
                  <Text style={styles.label}>Confirm Password</Text>
                  <TextInput
                    style={styles.input}
                    value={authConfirmPassword}
                    onChangeText={setAuthConfirmPassword}
                    placeholder="Re-enter password"
                    placeholderTextColor="#9C8F7A"
                    secureTextEntry={!showAuthPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {authConfirmPassword.length > 0 ? (
                    <Text
                      style={
                        authPassword === authConfirmPassword
                          ? styles.pwMatchOk
                          : styles.pwMatchError
                      }
                    >
                      {authPassword === authConfirmPassword
                        ? "✓ Passwords match"
                        : "✕ Passwords do not match"}
                    </Text>
                  ) : null}
                </>
              ) : null}
              <Pressable
                style={styles.advancedToggleBtn}
                onPress={() => setShowCustomServer((prev) => !prev)}
              >
                <Text style={styles.advancedToggleText}>
                  {showCustomServer
                    ? "Hide Custom Sync Server ▲"
                    : "Advanced: Custom Sync Server ▼"}
                </Text>
              </Pressable>
              {showCustomServer ? (
                <>
                  <Text style={styles.label}>Sync Server URL (Self-Hosted)</Text>
                  <TextInput
                    style={styles.input}
                    value={syncServerUrl}
                    onChangeText={setSyncServerUrl}
                    placeholder="https://before48-api.onrender.com"
                    placeholderTextColor="#9C8F7A"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                </>
              ) : null}
              <Pressable
                style={[styles.enableBtn, authBusy && styles.btnDisabled]}
                onPress={() => void handleCloudAuthSubmit()}
                disabled={authBusy}
              >
                <Text style={styles.enableBtnText}>
                  {authBusy
                    ? "Connecting... (waking server)"
                    : authMode === "register"
                      ? "Create Account & Sync"
                      : "Sign In & Sync"}
                </Text>
              </Pressable>
              {authMode === "login" ? (
                <Pressable
                  style={styles.advancedToggleBtn}
                  onPress={() => setResetMode("request")}
                >
                  <Text style={styles.advancedToggleText}>Forgot Password?</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>

        <Text style={styles.sectionTitle}>
          Recently Deleted{deletedItems.length > 0 ? ` (${deletedItems.length})` : ""}
        </Text>
        <View style={styles.infoBox}>
          {deletedItems.length === 0 ? (
            <Text style={styles.helperText}>
              No recently deleted items. Deleted tasks, events, and bills appear here so you can
              restore them anytime.
            </Text>
          ) : (
            <>
              <Text style={styles.helperText}>
                {deletedItems.length} deleted item{deletedItems.length === 1 ? "" : "s"} stored
                locally. Restore any item to bring it back to your active lists and sync it across
                devices.
              </Text>
              <View style={styles.deletedActionRow}>
                <Pressable
                  style={[styles.secondaryBtn, styles.flexBtn]}
                  onPress={() => setShowDeletedList((prev) => !prev)}
                >
                  <Text
                    style={styles.secondaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {showDeletedList ? "Hide List ▲" : `View Deleted (${deletedItems.length}) ▼`}
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.primaryBtn, styles.flexBtn, restoringAll && styles.btnDisabled]}
                  onPress={handleRestoreAll}
                  disabled={restoringAll}
                >
                  <Text
                    style={styles.primaryBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {restoringAll ? "Restoring..." : "Restore All"}
                  </Text>
                </Pressable>
              </View>
              {showDeletedList ? (
                <View style={styles.deletedListWrap}>
                  {deletedItems.map((entry) => {
                    const isRestoring = restoringId === entry.id;
                    const typeBadge =
                      entry.item_type === "task"
                        ? "Task"
                        : entry.item_type === "event"
                          ? "Event"
                          : "Bill";
                    return (
                      <View key={entry.id} style={styles.deletedItemRow}>
                        <View style={styles.deletedItemInfo}>
                          <View style={styles.deletedItemTitleRow}>
                            <Text style={styles.deletedTypePill}>{typeBadge}</Text>
                            <Text style={styles.deletedItemTitle} numberOfLines={1}>
                              {entry.title}
                            </Text>
                          </View>
                          <Text style={styles.deletedItemMeta} numberOfLines={1}>
                            Deleted {formatDateTime12h(new Date(entry.deleted_at))}
                          </Text>
                        </View>
                        <Pressable
                          style={[styles.restoreOneBtn, isRestoring && styles.btnDisabled]}
                          onPress={() => void handleRestoreOne(entry)}
                          disabled={isRestoring || restoringAll}
                        >
                          <Text style={styles.restoreOneBtnText}>
                            {isRestoring ? "..." : "Restore"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </>
          )}
        </View>

        <Text style={styles.sectionTitle}>Offline Backup (JSON)</Text>
        <View style={styles.infoBox}>
          <Text style={styles.helperText}>
            Export all events, tasks, bills, and completion history as a portable .json file, or
            paste a previous backup to merge it safely onto this phone.
          </Text>
          <View style={styles.cloudActionRow}>
            <Pressable
              style={[styles.primaryBtn, styles.flexBtn, exportingBackup && styles.btnDisabled]}
              onPress={() => void handleExportBackup()}
              disabled={exportingBackup}
            >
              <Text
                style={styles.primaryBtnText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {exportingBackup ? "Exporting..." : "Export .json"}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.secondaryBtn, styles.flexBtn]}
              onPress={() => setImportModalOpen(true)}
            >
              <Text
                style={styles.secondaryBtnText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                Import Backup
              </Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Alerts &amp; Reminders</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Notification Permission: {notifGranted ? "Granted" : "Not Granted"}
          </Text>
          <Text style={styles.helperText}>
            Includes customizable Kill Switch alerts (48h default), 3-day Event reminders, a 6:00
            PM summary reminder (6h before midnight reset) for incomplete Daily Tasks, and a 9:00
            AM Missed Yesterday recap for tasks and events you didn&apos;t complete or mark
            Attended.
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

      <Modal
        visible={importModalOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          if (!importingBackup) {
            setImportModalOpen(false);
          }
        }}
      >
        <Pressable
          style={styles.backupBackdrop}
          onPress={() => {
            if (!importingBackup) {
              setImportModalOpen(false);
            }
          }}
        >
          <Pressable style={styles.backupCard} onPress={() => undefined}>
            <Text style={styles.infoText}>Import Before48 Backup</Text>
            <Text style={styles.helperText}>
              Open your exported .json file, copy all text, and paste it below. Existing newer items
              will not be overwritten.
            </Text>
            <TextInput
              style={[styles.input, styles.backupInput]}
              value={importJsonText}
              onChangeText={setImportJsonText}
              placeholder='{"app":"before48","version":1,"items":[...]}'
              placeholderTextColor="#9C8F7A"
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              textAlignVertical="top"
            />
            <View style={styles.cloudActionRow}>
              <Pressable
                style={[styles.secondaryBtn, styles.flexBtn]}
                onPress={() => setImportModalOpen(false)}
                disabled={importingBackup}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryBtn, styles.flexBtn, importingBackup && styles.btnDisabled]}
                onPress={() => void handleImportBackup()}
                disabled={importingBackup}
              >
                <Text style={styles.primaryBtnText}>
                  {importingBackup ? "Importing..." : "Import & Merge"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} bottomOffset={24} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#000000",
  },
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#000000",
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
    color: "#F5F2E8",
    marginTop: 14,
    marginBottom: 4,
  },
  toggleLink: {
    color: "#E1DCC9",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
  },
  helperText: {
    fontSize: 12,
    color: "#E1DCC9",
    lineHeight: 18,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#E1DCC9",
    marginTop: 8,
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#F5F2E8",
  },
  rowActions: {
    gap: 10,
    marginTop: 14,
  },
  flexBtn: {
    flex: 1,
  },
  primaryBtn: {
    backgroundColor: "#412D15",
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  secondaryBtn: {
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#412D15",
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    color: "#F5F2E8",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  btnDisabled: {
    opacity: 0.7,
  },
  infoBox: {
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  infoText: {
    fontSize: 13,
    color: "#F5F2E8",
    fontWeight: "600",
  },
  enableBtn: {
    backgroundColor: "#412D15",
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  enableBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  deviceIdText: {
    fontSize: 12,
    color: "#E1DCC9",
    backgroundColor: "#1F150C",
    borderWidth: 1,
    borderColor: "#3A2817",
    padding: 10,
    borderRadius: 8,
  },
  cloudActionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  authModeRow: {
    flexDirection: "row",
    gap: 8,
  },
  authModePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#120B06",
    borderWidth: 1,
    borderColor: "#3A2817",
    alignItems: "center",
  },
  authModePillActive: {
    backgroundColor: "#412D15",
    borderColor: "#E1DCC9",
  },
  authModeText: {
    color: "#E1DCC9",
    fontSize: 12,
    fontWeight: "700",
  },
  authModeTextActive: {
    color: "#FFFFFF",
  },
  passwordLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  passwordToggleLink: {
    color: "#E1DCC9",
    fontSize: 12,
    fontWeight: "700",
    marginTop: 8,
  },
  pwChecklist: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  pwChip: {
    backgroundColor: "#120B06",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pwChipOk: {
    backgroundColor: "#2E2012",
    borderColor: "#412D15",
  },
  pwChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#9C8F7A",
  },
  pwChipTextOk: {
    color: "#A7F3D0",
  },
  pwMatchOk: {
    fontSize: 12,
    fontWeight: "700",
    color: "#A7F3D0",
  },
  pwMatchError: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FCA5A5",
  },
  advancedToggleBtn: {
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  advancedToggleText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#9C8F7A",
  },
  testBtnInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    maxWidth: "100%",
  },
  testResultsWrap: {
    marginTop: 10,
    gap: 8,
  },
  testResultRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  testResultOk: {
    backgroundColor: "#162B1E",
    borderColor: "#2E6B47",
  },
  testResultFail: {
    backgroundColor: "#2B131C",
    borderColor: "#881337",
  },
  testResultTextCol: {
    flex: 1,
    gap: 2,
  },
  testResultTitle: {
    color: "#F5F2E8",
    fontSize: 13,
    fontWeight: "700",
  },
  testResultModel: {
    color: "#A7F3D0",
    fontSize: 12,
    fontWeight: "700",
  },
  testResultMsg: {
    color: "#E1DCC9",
    fontSize: 11.5,
  },
  deletedActionRow: {
    flexDirection: "row",
    gap: 10,
  },
  deletedListWrap: {
    gap: 8,
    marginTop: 4,
  },
  deletedItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#120B06",
    borderWidth: 1,
    borderColor: "#3A2817",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  deletedItemInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  deletedItemTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  deletedTypePill: {
    fontSize: 10,
    fontWeight: "800",
    color: "#A7F3D0",
    backgroundColor: "#1F150C",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: "hidden",
  },
  deletedItemTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: "#F5F2E8",
  },
  deletedItemMeta: {
    fontSize: 11,
    color: "#E1DCC9",
  },
  restoreOneBtn: {
    backgroundColor: "#412D15",
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  restoreOneBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  otpInput: {
    textAlign: "center",
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 6,
  },
  backupBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.80)",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  backupCard: {
    backgroundColor: "#1F150C",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#3A2817",
    padding: 16,
    gap: 10,
  },
  backupInput: {
    minHeight: 160,
    maxHeight: 260,
    fontSize: 12,
  },
});
