import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Charcoal base. Violet means "you can act", green means done, amber means credits or excused. */
export const C = {
  bg: "#0B0B0D",
  panel: "#151519",
  panelRaised: "#1D1D23",
  line: "#2A2A31",
  text: "#EDEDF0",
  muted: "#9A9AA5",
  dim: "#83838F",
  violet: "#8E7CC3",
  violetSoft: "#211D30",
  green: "#6FAF8A",
  greenSoft: "#17261E",
  amber: "#C9A15A",
  coral: "#D98B7F",
  blue: "#7FA3CF",
};

type IconName = ComponentProps<typeof Ionicons>["name"];

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const content = <View style={[styles.screen, { paddingTop: Math.max(insets.top, 16) }]}>{children}</View>;
  if (!scroll) return content;
  return <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 110) }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{content}</ScrollView>;
}

export function Icon({ name, color = C.text, size = 20 }: { name: IconName; color?: string; size?: number }) {
  return <Ionicons name={name} color={color} size={size} />;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function Title({ children, size = 30 }: { children: ReactNode; size?: number }) {
  return <Text style={[styles.title, { fontSize: size, lineHeight: size + 4 }]}>{children}</Text>;
}

export function SectionTitle({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return <View style={styles.sectionHeader}><Text accessibilityRole="header" style={styles.sectionTitle}>{children}</Text>{action ? <Pressable accessibilityRole="button" hitSlop={12} onPress={onAction} style={({ pressed }) => pressed && styles.pressed}><Text style={styles.sectionAction}>{action}</Text></Pressable> : null}</View>;
}

export function Card({ children, style, accent }: { children: ReactNode; style?: object; accent?: string }) {
  return <View style={[styles.card, style, accent ? { borderColor: accent } : null]}>{children}</View>;
}

export function Pill({ children, color = C.muted, filled = false }: { children: ReactNode; color?: string; filled?: boolean }) {
  return <View style={[styles.pill, filled ? { backgroundColor: color, borderColor: color } : { borderColor: color + "88" }]}><Text style={[styles.pillText, { color: filled ? C.bg : color }]}>{children}</Text></View>;
}

export function ActionButton({ label, onPress, icon, secondary = false }: { label: string; onPress: () => void; icon?: IconName; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.button, secondary ? styles.buttonSecondary : styles.buttonPrimary, pressed && styles.pressed]}>{icon ? <Icon name={icon} size={18} color={secondary ? C.violet : C.bg} /> : null}<Text style={[styles.buttonText, { color: secondary ? C.violet : C.bg }]}>{label}</Text></Pressable>;
}

export function ProgressBar({ value, color = C.green }: { value: number; color?: string }) {
  return <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, value * 100))}%`, backgroundColor: color }]} /></View>;
}

export function Metric({ label, value, detail, color = C.text }: { label: string; value: string; detail?: string; color?: string }) {
  return <Card style={styles.metric}><Text style={styles.metricLabel}>{label}</Text><Text style={[styles.metricValue, { color }]}>{value}</Text>{detail ? <Text style={styles.metricDetail}>{detail}</Text> : null}</Card>;
}

export function CheckButton({ checked, onPress, color = C.green, label }: { checked: boolean; onPress: () => void; color?: string; label?: string }) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onPress} style={({ pressed }) => [styles.checkTarget, pressed && { opacity: 0.72 }]}><View style={[styles.check, checked ? { backgroundColor: color, borderColor: color } : null]}>{checked ? <Icon name="checkmark" size={16} color={C.bg} /> : null}</View></Pressable>;
}

/** One segment per routine, in time order: the shape of today at a glance. */
export function DayLine({ items }: { items: { id: string; status: "pending" | "done" | "excused" }[] }) {
  const done = items.filter((item) => item.status === "done").length;
  return <View accessible accessibilityLabel={`${done} of ${items.length} routines done`} style={styles.dayLine}>{items.map((item) => <View key={item.id} style={[styles.segment, item.status === "done" && { backgroundColor: C.green }, item.status === "excused" && { backgroundColor: C.amber + "66" }]} />)}</View>;
}

/** Rows that belong together sit on one surface, separated by hairlines. */
export function Group({ children }: { children: ReactNode }) {
  return <View style={styles.group}>{children}</View>;
}

export const ui = {};

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: C.bg },
  scrollContent: { flexGrow: 1 },
  screen: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 20, gap: 22 },
  eyebrow: { color: C.muted, fontSize: 14, fontWeight: "500" },
  title: { color: C.text, fontWeight: "700", letterSpacing: -0.6 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "600" },
  sectionAction: { color: C.violet, fontSize: 14, fontWeight: "600" },
  card: { backgroundColor: C.panel, borderRadius: 16, padding: 16 },
  group: { backgroundColor: C.panel, borderRadius: 16, paddingHorizontal: 14 },
  pill: { alignSelf: "flex-start", borderRadius: 6, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 },
  pillText: { fontSize: 12, fontWeight: "600" },
  button: { minHeight: 48, borderRadius: 12, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonPrimary: { backgroundColor: C.violet },
  buttonSecondary: { backgroundColor: C.violetSoft },
  buttonText: { fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.72 },
  progressTrack: { height: 6, backgroundColor: C.line, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },
  metric: { flex: 1, gap: 4 },
  metricLabel: { color: C.muted, fontSize: 13 },
  metricValue: { fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] },
  metricDetail: { color: C.dim, fontSize: 12 },
  checkTarget: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  check: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: C.dim, alignItems: "center", justifyContent: "center" },
  dayLine: { flexDirection: "row", gap: 4, minHeight: 14 },
  segment: { flex: 1, height: 14, borderRadius: 3, backgroundColor: C.line },
});
