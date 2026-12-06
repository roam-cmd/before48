import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { ProviderFailureDetail } from "../types/api";

interface ExtractionErrorBannerProps {
  imageUri: string;
  message: string;
  code: string;
  providerErrors: ProviderFailureDetail[];
  retryAt: string | null;
  onRetry: () => void;
  onOpenSettings: () => void;
  onDismiss: () => void;
}

export function formatCountdownLabel(retryAtIso: string, nowMs: number): {
  remainingMs: number;
  label: string;
} {
  const target = new Date(retryAtIso);
  if (Number.isNaN(target.getTime())) {
    return { remainingMs: 0, label: "" };
  }
  const remainingMs = Math.max(0, target.getTime() - nowMs);
  if (remainingMs === 0) {
    return { remainingMs: 0, label: "Quota reset window reached — you can retry now." };
  }

  const totalSec = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  let durationText: string;
  if (hours > 0) {
    durationText = `~${hours}h ${mins}m`;
  } else if (mins > 0) {
    durationText = `${mins}m ${secs}s`;
  } else {
    durationText = `${secs}s`;
  }

  const resetClock = target.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return {
    remainingMs,
    label: `Quota resets in ${durationText} (at ${resetClock})`,
  };
}

export function ExtractionErrorBanner({
  imageUri,
  message,
  code,
  providerErrors,
  retryAt,
  onRetry,
  onOpenSettings,
  onDismiss,
}: ExtractionErrorBannerProps): React.JSX.Element {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!retryAt) {
      return;
    }
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [retryAt]);

  const countdown = retryAt ? formatCountdownLabel(retryAt, nowMs) : null;
  const retryDisabled = countdown !== null && countdown.remainingMs > 0;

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
          {countdown && countdown.label ? (
            <View style={styles.countdownBadge}>
              <Text style={styles.countdownText}>{countdown.label}</Text>
            </View>
          ) : null}
          {providerErrors.map((err, index) => (
            <Text key={`${err.provider}-${index}`} style={styles.detail}>
              • {err.provider}
              {err.status_code !== null ? ` (${err.status_code})` : ""}: {err.reason}
            </Text>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable
          style={[styles.retryBtn, retryDisabled && styles.retryBtnDisabled]}
          onPress={onRetry}
          disabled={retryDisabled}
        >
          <Text style={styles.retryText}>
            {retryDisabled ? "Retry Locked" : "Retry"}
          </Text>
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
    backgroundColor: "#2A1215",
    borderColor: "#7F1D1D",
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
    backgroundColor: "#183D3D",
  },
  textCol: {
    flex: 1,
  },
  heading: {
    color: "#FECACA",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 2,
  },
  message: {
    color: "#FCA5A5",
    fontSize: 13,
    lineHeight: 18,
  },
  countdownBadge: {
    backgroundColor: "#451A1A",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
  },
  countdownText: {
    color: "#FECACA",
    fontSize: 12,
    fontWeight: "700",
  },
  detail: {
    color: "#FCA5A5",
    fontSize: 12,
    marginTop: 4,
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
  retryBtnDisabled: {
    backgroundColor: "#334155",
  },
  retryText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  settingsBtn: {
    backgroundColor: "#5C8374",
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
    color: "#FCA5A5",
    fontSize: 13,
    fontWeight: "600",
  },
});
