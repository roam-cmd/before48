import { createNavigationContainerRef, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdatePromptModal } from "./src/components/UpdatePromptModal";
import type { RootStackParamList } from "./src/navigation/types";
import { HomeScreen } from "./src/screens/HomeScreen";
import { IntroScreen } from "./src/screens/IntroScreen";
import { ItemDetailScreen } from "./src/screens/ItemDetailScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import {
  configureForegroundNotifications,
  ensureNotificationChannel,
} from "./src/services/notificationService";
import { getOrCreateDeviceId } from "./src/services/secureStorage";
import {
  checkForOtaUpdate,
  downloadAndApplyOtaUpdate,
  type UpdateInfo,
} from "./src/services/updateService";
import { COLORS } from "./src/theme/colors";

configureForegroundNotifications();

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

export default function App(): React.JSX.Element {
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState<boolean>(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    void getOrCreateDeviceId();
    void ensureNotificationChannel();

    void checkForOtaUpdate().then((res) => {
      if (res.isAvailable) {
        setUpdateInfo(res.info ?? null);
        setUpdateModalOpen(true);
      }
    });

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      const openTimer =
        typeof data === "object" && data !== null && "openTimer" in data
          ? Boolean(data.openTimer)
          : false;
      const itemId =
        typeof data === "object" && data !== null && "itemId" in data
          ? data.itemId
          : null;
      if (!navigationRef.isReady()) {
        return;
      }
      if (openTimer) {
        navigationRef.navigate("Home");
      } else if (typeof itemId === "string") {
        navigationRef.navigate("ItemDetail", { itemId });
      }
    });

    return () => {
      sub.remove();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef}>
        <StatusBar style="light" />
        <Stack.Navigator
          initialRouteName="Intro"
          screenOptions={{
            headerStyle: { backgroundColor: COLORS.bg },
            headerTintColor: COLORS.textPrimary,
            headerTitleStyle: { fontWeight: "700", color: COLORS.textPrimary },
            contentStyle: { backgroundColor: COLORS.bg },
          }}
        >
          <Stack.Screen
            name="Intro"
            component={IntroScreen}
            options={{ headerShown: false, animation: "fade" }}
          />
          <Stack.Screen
            name="Home"
            component={HomeScreen}
            options={{ headerShown: false, animation: "fade" }}
          />
          <Stack.Screen
            name="ItemDetail"
            component={ItemDetailScreen}
            options={({ route }) => ({
              title: route.params?.itemId ? "Edit Item" : "New Item",
            })}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ title: "API Keys & Settings" }}
          />
        </Stack.Navigator>
      </NavigationContainer>

      <UpdatePromptModal
        visible={updateModalOpen}
        info={updateInfo}
        downloading={downloadingUpdate}
        errorMessage={updateError}
        onDismiss={() => setUpdateModalOpen(false)}
        onUpdateNow={() => {
          setDownloadingUpdate(true);
          setUpdateError(null);
          void downloadAndApplyOtaUpdate().catch((err) => {
            setDownloadingUpdate(false);
            setUpdateError(
              err instanceof Error ? err.message : "Could not download update.",
            );
          });
        }}
      />
    </SafeAreaProvider>
  );
}
