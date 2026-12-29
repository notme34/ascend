import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { HapticTab } from "@/components/haptic-tab";
import { C } from "@/components/ascend-ui";

type TabIcon = ComponentProps<typeof Ionicons>["name"];

function TabBarIcon({ name, color }: { name: TabIcon; color: string }) {
  return <Ionicons name={name} size={21} color={color} />;
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.OS === "web" ? 12 : Math.max(insets.bottom, 8);
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: C.violet, tabBarInactiveTintColor: C.dim, tabBarButton: HapticTab, tabBarStyle: { paddingTop: 9, paddingBottom: bottomPadding, height: 60 + bottomPadding, backgroundColor: C.panel, borderTopColor: C.line, borderTopWidth: 1 }, tabBarLabelStyle: { fontSize: 12, fontWeight: "600" } }}>
    <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color }) => <TabBarIcon name="home-outline" color={String(color)} /> }} />
    <Tabs.Screen name="daily" options={{ title: "Daily", tabBarIcon: ({ color }) => <TabBarIcon name="calendar-outline" color={String(color)} /> }} />
    <Tabs.Screen name="missions" options={{ title: "Missions", tabBarIcon: ({ color }) => <TabBarIcon name="checkmark-circle-outline" color={String(color)} /> }} />
    <Tabs.Screen name="focus" options={{ title: "Focus", tabBarIcon: ({ color }) => <TabBarIcon name="timer-outline" color={String(color)} /> }} />
    <Tabs.Screen name="more" options={{ title: "More", tabBarIcon: ({ color }) => <TabBarIcon name="grid-outline" color={String(color)} /> }} />
  </Tabs>;
}
