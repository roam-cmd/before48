import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../theme/colors";

export type ActiveTab = "analytics" | "event" | "task" | "kill_switch" | "calendar";

interface BottomNavBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

const NAV_ITEMS: {
  key: ActiveTab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: "analytics", label: "Progress", icon: "bar-chart-outline", activeIcon: "bar-chart" },
  { key: "event", label: "Events", icon: "today-outline", activeIcon: "today" },
  { key: "task", label: "Tasks", icon: "git-branch-outline", activeIcon: "git-branch" },
  { key: "kill_switch", label: "Bills", icon: "flash-outline", activeIcon: "flash" },
  { key: "calendar", label: "Calendar", icon: "calendar-outline", activeIcon: "calendar" },
];

function BottomNavBarComponent({
  activeTab,
  onSelectTab,
}: BottomNavBarProps): React.JSX.Element {
  return (
    <View style={styles.dockWrap}>
      <View style={styles.dock}>
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <Pressable
              key={item.key}
              style={[styles.navItem, isActive && styles.navItemActive]}
              onPress={() => onSelectTab(item.key)}
            >
              <Ionicons
                name={isActive ? item.activeIcon : item.icon}
                size={20}
                color={isActive ? COLORS.white : COLORS.accent}
              />
              {isActive ? <Text style={styles.activeLabel}>{item.label}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export const BottomNavBar = React.memo(BottomNavBarComponent);

const styles = StyleSheet.create({
  dockWrap: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    paddingTop: 6,
    backgroundColor: COLORS.bg,
  },
  dock: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surfaceDeep,
    borderRadius: 28,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 6,
  },
  navItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 22,
    gap: 6,
  },
  navItemActive: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
  },
  activeLabel: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
});
