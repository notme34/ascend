import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { C, Group, Icon, Screen, Title } from "@/components/ascend-ui";

const modules = [
  { slug: "learning", title: "Learn", detail: "Subjects, review queue, flashcards", icon: "school-outline" as const },
  { slug: "reading", title: "Read", detail: "Books, sessions, notes", icon: "book-outline" as const },
  { slug: "fitness", title: "Fitness", detail: "Plans, workouts, recovery", icon: "barbell-outline" as const },
  { slug: "nutrition", title: "Nutrition", detail: "Food journal without food debt", icon: "nutrition-outline" as const },
  { slug: "finance", title: "Finance", detail: "Expenses, budgets, awareness", icon: "wallet-outline" as const },
  { slug: "insights", title: "Insights", detail: "Patterns, trends, weekly review", icon: "analytics-outline" as const },
  { slug: "assistant", title: "Assistant", detail: "Local AI when installed", icon: "sparkles-outline" as const },
  { slug: "settings", title: "Settings", detail: "Privacy, backup, reminders", icon: "settings-outline" as const },
];

export default function MoreScreen() {
  return <Screen>
    <View><Title>More</Title><Text style={styles.sub}>Everything stays on this device. No account needed.</Text></View>
    <Group>{modules.map((item, i) => <Pressable accessibilityRole="button" key={item.slug} onPress={() => router.push(`/module/${item.slug}`)} style={({ pressed }) => [styles.row, i > 0 && styles.divided, pressed && { opacity: 0.7 }]}><Icon name={item.icon} color={C.violet} size={22} /><View style={styles.copy}><Text style={styles.name}>{item.title}</Text><Text style={styles.detail}>{item.detail}</Text></View><Icon name="chevron-forward" color={C.dim} size={18} /></Pressable>)}</Group>
  </Screen>;
}
const styles = StyleSheet.create({ sub: { color: C.muted, fontSize: 14, marginTop: 4 }, row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 }, divided: { borderTopWidth: 1, borderTopColor: C.line }, copy: { flex: 1, gap: 3 }, name: { color: C.text, fontSize: 16, fontWeight: "600" }, detail: { color: C.muted, fontSize: 13 } });
