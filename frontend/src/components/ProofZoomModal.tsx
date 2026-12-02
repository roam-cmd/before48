import React, { useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export interface ProofImageSource {
  uri: string;
  headers?: Record<string, string>;
}

interface ProofZoomModalProps {
  visible: boolean;
  source: ProofImageSource | null;
  title: string;
  onClose: () => void;
}

export function ProofZoomModal({
  visible,
  source,
  title,
  onClose,
}: ProofZoomModalProps): React.JSX.Element {
  const [zoomed, setZoomed] = useState(false);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.backdrop}>
        <View style={styles.topBar}>
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.topActions}>
            <Pressable
              style={styles.topButton}
              onPress={() => setZoomed((prev) => !prev)}
            >
              <Text style={styles.topButtonText}>{zoomed ? "Fit" : "Zoom 2x"}</Text>
            </Pressable>
            <Pressable style={styles.closeButton} onPress={onClose}>
              <Text style={styles.closeButtonText}>Close</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          maximumZoomScale={3}
          minimumZoomScale={1}
          horizontal={zoomed}
        >
          {source ? (
            <Pressable onPress={() => setZoomed((prev) => !prev)}>
              <Image
                source={source}
                style={zoomed ? styles.imageZoomed : styles.imageFit}
                resizeMode="contain"
              />
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "#090D16",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  titleText: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "600",
    marginRight: 12,
  },
  topActions: {
    flexDirection: "row",
    gap: 8,
  },
  topButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: "#1E293B",
  },
  topButtonText: {
    color: "#E2E8F0",
    fontSize: 13,
    fontWeight: "600",
  },
  closeButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: "#334155",
  },
  closeButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 12,
  },
  imageFit: {
    width: 340,
    height: 540,
  },
  imageZoomed: {
    width: 680,
    height: 1080,
  },
});
