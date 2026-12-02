import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { checkHealth } from "../api/client";
import {
  getNotificationPermissionGranted,
  requestNotificationPermission,
} from "../services/notificationService";
import {
  getApiBaseUrlOverride,
  getEnvApiBaseUrl,
  getOrCreateDeviceId,
  getVisionKeys,
  saveApiBaseUrlOverride,
  saveVisionKeys,
} from "../services/secureStorage";
import { validateApiBaseUrl } from "../utils/dateUtils";

export function SettingsScreen(): React.JSX.Element {
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testingHealth, setTestingHealth] = useState<boolean>(false);

  const [geminiKey, setGeminiKey] = useState<string>("");
  const [openaiKey, setOpenaiKey] = useState<string>("");
  const [openrouterKey, setOpenrouterKey] = useState<string>("");
  const [showKeys, setShowKeys] = useState<boolean>(false);

  const [apiOverride, setApiOverride] = useState<string>("");
  const [deviceId, setDeviceId] = useState<string>("");
  const [notifGranted, setNotifGranted] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [keys, override, devId, granted] = await Promise.all([
        getVisionKeys(),
        getApiBaseUrlOverride(),
        getOrCreateDeviceId(),
        getNotificationPermissionGranted(),
      ]);
      if (!active) {
        return;
      }
      setGeminiKey(keys.geminiKey ?? "");
      setOpenaiKey(keys.openaiKey ?? "");
      setOpenrouterKey(keys.openrouterKey ?? "");
      setApiOverride(override ?? "");
      setDeviceId(devId);
      setNotifGranted(granted);
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    const trimmedOverride = apiOverride.trim();
    if (trimmedOverride) {
      const validation = validateApiBaseUrl(trimmedOverride);
      if (!validation.ok) {
        Alert.alert("Invalid Server URL", validation.error);
        return;
      }
    }

    setSaving(true);
    try {
      await Promise.all([
        saveVisionKeys({
          geminiKey: geminiKey.trim() || null,
          openaiKey: openaiKey.trim() || null,
          openrouterKey: openrouterKey.trim() || null,
        }),
        saveApiBaseUrlOverride(trimmedOverride || null),
      ]);
      Alert.alert("Saved", "Encrypted API keys and server settings saved on-device.");
    } catch (err) {
      Alert.alert(
        "Save Failed",
        err instanceof Error ? err.message : "Could not save settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestHealth = async () => {
    const trimmedOverride = apiOverride.trim();
    let targetUrl: string | undefined;
    if (trimmedOverride) {
      const validation = validateApiBaseUrl(trimmedOverride);
      if (!validation.ok) {
        Alert.alert("Invalid Server URL", validation.error);
        return;
      }
      targetUrl = validation.normalized;
    }

    setTestingHealth(true);
    try {
      const health = await checkHealth(targetUrl);
      Alert.alert("Connected", `Server responded: ${health.service} (${health.status})`);
    } catch (err) {
      Alert.alert(
        "Connection Failed",
        err instanceof Error ? err.message : "Could not reach backend server.",
      );
    } finally {
      setTestingHealth(false);
    }
  };

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotifGranted(granted);
    if (!granted) {
      Alert.alert(
        "Permission Denied",
        "Enable notifications for DropDate in Android system settings to receive 48h Kill Switch alerts.",
      );
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#2563EB" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Vision API Keys (BYOK)</Text>
          <Pressable onPress={() => setShowKeys((prev) => !prev)}>
            <Text style={styles.toggleLink}>{showKeys ? "Hide Keys" : "Show Keys"}</Text>
          </Pressable>
        </View>
        <Text style={styles.helperText}>
          Keys are stored strictly in Android Keystore via expo-secure-store and sent per-request.
          Failover priority: 1. Gemini → 2. OpenAI → 3. OpenRouter.
        </Text>

        <Text style={styles.label}>1. Gemini API Key</Text>
        <TextInput
          style={styles.input}
          value={geminiKey}
          onChangeText={setGeminiKey}
          placeholder="AIza..."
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
          secureTextEntry={!showKeys}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.sectionTitle}>Backend Server</Text>
        <Text style={styles.helperText}>
          Default from environment: {getEnvApiBaseUrl()}. Override below for a physical phone on
          LAN (e.g. http://192.168.1.100:8000) or HTTPS production URL.
        </Text>

        <TextInput
          style={styles.input}
          value={apiOverride}
          onChangeText={setApiOverride}
          placeholder={getEnvApiBaseUrl()}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />

        <View style={styles.rowActions}>
          <Pressable
            style={[styles.secondaryBtn, testingHealth && styles.btnDisabled]}
            onPress={() => void handleTestHealth()}
            disabled={testingHealth}
          >
            <Text style={styles.secondaryBtnText}>
              {testingHealth ? "Testing..." : "Test Connection"}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.primaryBtn, saving && styles.btnDisabled]}
            onPress={() => void handleSave()}
            disabled={saving}
          >
            <Text style={styles.primaryBtnText}>{saving ? "Saving..." : "Save Settings"}</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>48h Kill Switch Alerts</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Notification Permission: {notifGranted ? "Granted" : "Not Granted"}
          </Text>
          {!notifGranted ? (
            <Pressable style={styles.enableBtn} onPress={() => void handleEnableNotifications()}>
              <Text style={styles.enableBtnText}>Enable Notifications</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Device Scope ID</Text>
        <Text style={styles.deviceIdText} selectable>
          {deviceId}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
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
    color: "#0F172A",
    marginTop: 14,
    marginBottom: 4,
  },
  toggleLink: {
    color: "#2563EB",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
  },
  helperText: {
    fontSize: 12,
    color: "#64748B",
    lineHeight: 18,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
    marginTop: 8,
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  rowActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: "#0F172A",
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
    backgroundColor: "#E2E8F0",
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryBtnText: {
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "700",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  infoBox: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  infoText: {
    fontSize: 13,
    color: "#334155",
    fontWeight: "600",
  },
  enableBtn: {
    backgroundColor: "#2563EB",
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
    color: "#475569",
    backgroundColor: "#E2E8F0",
    padding: 10,
    borderRadius: 8,
  },
});
