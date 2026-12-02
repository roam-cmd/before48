import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { ProviderFailureDetail } from "../types/api";

interface ExtractionErrorBannerProps {
  imageUri: string;
  message: string;
  code: string;
  providerErrors: ProviderFailureDetail[];
  onRetry: () => void;
  onOpenSettings: () => void;
  onDismiss: () => void;
}

export function ExtractionErrorBanner({
  imageUri,
  message,
  code,
  providerErrors,
  onRetry,
  onOpenSettings,
  onDismiss,
}: ExtractionErrorBannerProps): React.JSX.Element {
  const showSettingsHint =
    code === "NO_VISION_KEYS" ||
    code === "VISION_PROVIDERS_EXHAUSTED" ||
    code === "VISION_REQUEST_REJECTED";

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Image source={{ uri: imageUri }} style={styles.thumb} resizeMode="cover" />
        <View style={styles.textCol}>
          <Text style={styles.heading}>Extraction Failed</Text>
          <Text style={styles.message}>{message}</Text>
          {providerErrors.map((err, index) => (
            <Text key={`${err.provider}-${index}`} style={styles.detail}>
              • {err.provider}
              {err.status_code !== null ? ` (${err.status_code})` : ""}: {err.reason}
            </Text>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable style={styles.retryBtn} onPress={onRetry}>
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
        {showSettingsHint ? (
          <Pressable style={styles.settingsBtn} onPress={onOpenSettings}>
            <Text style={styles.settingsText}>Open API Keys</Text>
          </Pressable>
        ) : null}
        <Pressable style={styles.dismissBtn} onPress={onDismiss}>
          <Text style={styles.dismissText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  row: {
    flexDirection: "row",
    gap: 12,
  },
  thumb: {
    width: 56,
    height: 76,
    borderRadius: 8,
    backgroundColor: "#E2E8F0",
  },
  textCol: {
    flex: 1,
  },
  heading: {
    color: "#991B1B",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 2,
  },
  message: {
    color: "#7F1D1D",
    fontSize: 13,
    lineHeight: 18,
  },
  detail: {
    color: "#991B1B",
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  retryBtn: {
    backgroundColor: "#DC2626",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  settingsBtn: {
    backgroundColor: "#1E293B",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  settingsText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  dismissBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  dismissText: {
    color: "#7F1D1D",
    fontSize: 13,
    fontWeight: "600",
  },
});
