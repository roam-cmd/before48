import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  buildProofImageSource,
  DropDateApiError,
  extractScreenshot,
  listItems,
  type ScreenshotAssetInput,
  updateItem,
} from "../api/client";
import { ExtractionErrorBanner } from "../components/ExtractionErrorBanner";
import { ItemCard } from "../components/ItemCard";
import { type ProofImageSource, ProofZoomModal } from "../components/ProofZoomModal";
import type { RootStackParamList } from "../navigation/types";
import { exportItemIcs } from "../services/icsExportService";
import { syncItemNotification } from "../services/notificationService";
import { hasAnyVisionKey } from "../services/secureStorage";
import type { ItemResponse, ProviderFailureDetail } from "../types/api";

type Props = NativeStackScreenProps<RootStackParamList, "Home">;
type FilterTab = "all" | "event" | "kill_switch";

interface PendingExtractionError {
  asset: ScreenshotAssetInput;
  message: string;
  code: string;
  providerErrors: ProviderFailureDetail[];
}

export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const [items, setItems] = useState<ItemResponse[]>([]);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [extracting, setExtracting] = useState<boolean>(false);
  const [hasKeys, setHasKeys] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [extractionError, setExtractionError] = useState<PendingExtractionError | null>(null);
  const [imageSources, setImageSources] = useState<Record<string, ProofImageSource>>({});
  const [zoomTarget, setZoomTarget] = useState<{
    title: string;
    source: ProofImageSource;
  } | null>(null);

  const loadFeed = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const [listResult, keysConfigured] = await Promise.all([listItems(), hasAnyVisionKey()]);
      setItems(listResult.items);
      setHasKeys(keysConfigured);

      const entries = await Promise.all(
        listResult.items.map(async (item) => {
          const source = await buildProofImageSource(item.image_url);
          return [item.id, source] as const;
        }),
      );
      setImageSources(Object.fromEntries(entries));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not load items from the server.";
      setLoadError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadFeed(false);
    }, [loadFeed]),
  );

  const runExtraction = useCallback(
    async (asset: ScreenshotAssetInput) => {
      setExtracting(true);
      setExtractionError(null);
      try {
        const created = await extractScreenshot(asset);
        await syncItemNotification(created);
        navigation.navigate("ItemDetail", {
          itemId: created.id,
          initialItem: created,
        });
      } catch (err) {
        if (err instanceof DropDateApiError) {
          setExtractionError({
            asset,
            message: err.detail,
            code: err.code,
            providerErrors: err.providerErrors,
          });
        } else {
          setExtractionError({
            asset,
            message: err instanceof Error ? err.message : "Unexpected error during extraction.",
            code: "UNKNOWN_ERROR",
            providerErrors: [],
          });
        }
      } finally {
        setExtracting(false);
      }
    },
    [navigation],
  );

  const handlePickScreenshot = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission Required",
        "Please grant photo library access so DropDate can read your screenshot.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.9,
    });

    if (result.canceled || result.assets.length === 0) {
      return;
    }

    const picked = result.assets[0];
    await runExtraction({
      uri: picked.uri,
      fileName: picked.fileName ?? "screenshot.jpg",
      mimeType: picked.mimeType ?? "image/jpeg",
    });
  }, [runExtraction]);

  const handleExportIcs = useCallback(async (item: ItemResponse) => {
    try {
      await exportItemIcs(item.id);
    } catch (err) {
      Alert.alert(
        "Calendar Export Failed",
        err instanceof Error ? err.message : "Could not export .ics file.",
      );
    }
  }, []);

  const handleOpenCancelUrl = useCallback(async (item: ItemResponse) => {
    if (!item.cancel_url) {
      return;
    }
    try {
      await Linking.openURL(item.cancel_url);
    } catch {
      Alert.alert("Could Not Open URL", `Unable to open ${item.cancel_url}`);
    }
  }, []);

  const handleToggleCanceled = useCallback(async (item: ItemResponse, nextCanceled: boolean) => {
    try {
      const updated = await updateItem(item.id, { is_canceled: nextCanceled });
      await syncItemNotification(updated);
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
    } catch (err) {
      Alert.alert(
        "Update Failed",
        err instanceof Error ? err.message : "Could not update item status.",
      );
    }
  }, []);

  const filteredItems = useMemo(() => {
    if (filter === "all") {
      return items;
    }
    return items.filter((item) => item.item_type === filter);
  }, [filter, items]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>DropDate</Text>
          <Text style={styles.subtitle}>Events &amp; Trial Kill Switches</Text>
        </View>
        <Pressable
          style={styles.settingsBtn}
          onPress={() => navigation.navigate("Settings")}
        >
          <Text style={styles.settingsBtnText}>API Keys</Text>
          {!hasKeys ? <View style={styles.keyDot} /> : null}
        </Pressable>
      </View>

      <View style={styles.filterRow}>
        {(
          [
            { key: "all", label: "All" },
            { key: "event", label: "Events" },
            { key: "kill_switch", label: "Kill Switches" },
          ] as const
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={[styles.filterPill, active && styles.filterPillActive]}
              onPress={() => setFilter(tab.key)}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.content}>
        {extractionError ? (
          <ExtractionErrorBanner
            imageUri={extractionError.asset.uri}
            message={extractionError.message}
            code={extractionError.code}
            providerErrors={extractionError.providerErrors}
            onRetry={() => void runExtraction(extractionError.asset)}
            onOpenSettings={() => navigation.navigate("Settings")}
            onDismiss={() => setExtractionError(null)}
          />
        ) : null}

        {loadError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable style={styles.retryInlineBtn} onPress={() => void loadFeed(false)}>
              <Text style={styles.retryInlineText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={styles.loadingLabel}>Loading your items...</Text>
          </View>
        ) : (
          <FlatList
            data={filteredItems}
            keyExtractor={(item) => item.id}
            contentContainerStyle={
              filteredItems.length === 0 ? styles.emptyContainer : styles.listContent
            }
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} />
            }
            renderItem={({ item }) => {
              const source = imageSources[item.id] ?? null;
              return (
                <ItemCard
                  item={item}
                  imageSource={source}
                  onPressCard={() =>
                    navigation.navigate("ItemDetail", { itemId: item.id, initialItem: item })
                  }
                  onPressThumb={() => {
                    if (source) {
                      setZoomTarget({ title: item.title, source });
                    }
                  }}
                  onExportIcs={() => void handleExportIcs(item)}
                  onOpenCancelUrl={() => void handleOpenCancelUrl(item)}
                  onToggleCanceled={(nextVal) => void handleToggleCanceled(item, nextVal)}
                />
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No screenshots yet</Text>
                <Text style={styles.emptySub}>
                  Tap &ldquo;Upload Screenshot&rdquo; below to extract an Event (.ics) or a Free
                  Trial Kill Switch (48h alert).
                </Text>
              </View>
            }
          />
        )}
      </View>

      <View style={styles.fabContainer}>
        <Pressable
          style={[styles.fab, extracting && styles.fabDisabled]}
          onPress={() => void handlePickScreenshot()}
          disabled={extracting}
        >
          {extracting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.fabText}>+ Upload Screenshot</Text>
          )}
        </Pressable>
      </View>

      {extracting ? (
        <View style={styles.extractOverlay}>
          <View style={styles.extractCard}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={styles.extractTitle}>Analyzing Screenshot...</Text>
            <Text style={styles.extractSub}>
              Extracting dates, venue, or cancellation link
            </Text>
          </View>
        </View>
      ) : null}

      <ProofZoomModal
        visible={zoomTarget !== null}
        source={zoomTarget?.source ?? null}
        title={zoomTarget?.title ?? "Screenshot Proof"}
        onClose={() => setZoomTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  brand: {
    fontSize: 24,
    fontWeight: "800",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  settingsBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 6,
  },
  settingsBtnText: {
    color: "#0F172A",
    fontSize: 13,
    fontWeight: "700",
  },
  keyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E11D48",
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: "#E2E8F0",
  },
  filterPillActive: {
    backgroundColor: "#0F172A",
  },
  filterText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  filterTextActive: {
    color: "#FFFFFF",
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  listContent: {
    paddingBottom: 96,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingBottom: 96,
  },
  emptyBox: {
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 20,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  loadingLabel: {
    color: "#64748B",
    fontSize: 14,
  },
  errorBox: {
    backgroundColor: "#FFF7ED",
    borderColor: "#FDBA74",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: "#9A3412",
    fontSize: 13,
  },
  retryInlineBtn: {
    backgroundColor: "#EA580C",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retryInlineText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  fabContainer: {
    position: "absolute",
    bottom: 20,
    left: 16,
    right: 16,
  },
  fab: {
    backgroundColor: "#2563EB",
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
  fabDisabled: {
    opacity: 0.7,
  },
  fabText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  extractOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  extractCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
    gap: 10,
  },
  extractTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  extractSub: {
    fontSize: 13,
    color: "#64748B",
    textAlign: "center",
  },
});
