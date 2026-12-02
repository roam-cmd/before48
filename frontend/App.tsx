import { createNavigationContainerRef, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import React, { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { RootStackParamList } from "./src/navigation/types";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ItemDetailScreen } from "./src/screens/ItemDetailScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import {
  configureForegroundNotifications,
  ensureNotificationChannel,
} from "./src/services/notificationService";
import { getOrCreateDeviceId } from "./src/services/secureStorage";

configureForegroundNotifications();

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

export default function App(): React.JSX.Element {
  useEffect(() => {
    void getOrCreateDeviceId();
    void ensureNotificationChannel();

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      const itemId =
        typeof data === "object" && data !== null && "itemId" in data
          ? data.itemId
          : null;
      if (typeof itemId === "string" && navigationRef.isReady()) {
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
        <StatusBar style="dark" />
        <Stack.Navigator
          initialRouteName="Home"
          screenOptions={{
            headerStyle: { backgroundColor: "#F8FAFC" },
            headerTintColor: "#0F172A",
            headerTitleStyle: { fontWeight: "700" },
          }}
        >
          <Stack.Screen
            name="Home"
            component={HomeScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="ItemDetail"
            component={ItemDetailScreen}
            options={{ title: "Edit Item" }}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ title: "API Keys & Server" }}
          />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
