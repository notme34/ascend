import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const C = {
  bg: "#0B0D0C",
  panel: "#141816",
  panelRaised: "#1B211D",
  line: "#293129",
  text: "#F2F4EE",
  muted: "#9AA59B",
  dim: "#667168",
  lime: "#C8F36B",
  limeSoft: "#25351A",
  amber: "#F5C969",
  coral: "#F28C7B",
  blue: "#8AB8FF",
};

type IconName = ComponentProps<typeof Ionicons>["name"];

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const content = <View style={[styles.screen, { paddingTop: Math.max(insets.top, 16) }]}>{children}</View>;
  if (!scroll) return content;
  return <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 110) }]} showsVerticalScrollIndicator={false}>{content}</ScrollView>;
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
  return <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>{children}</Text>{action ? <Pressable onPress={onAction}><Text style={styles.sectionAction}>{action}</Text></Pressable> : null}</View>;
}

export function Card({ children, style, accent }: { children: ReactNode; style?: object; accent?: string }) {
  return <View style={[styles.card, style, accent ? { borderColor: accent } : null]}>{children}</View>;
}

export function Pill({ children, color = C.muted, filled = false }: { children: ReactNode; color?: string; filled?: boolean }) {
  return <View style={[styles.pill, filled ? { backgroundColor: color, borderColor: color } : { borderColor: color + "88" }]}><Text style={[styles.pillText, { color: filled ? C.bg : color }]}>{children}</Text></View>;
}

export function ActionButton({ label, onPress, icon, secondary = false }: { label: string; onPress: () => void; icon?: IconName; secondary?: boolean }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.button, secondary ? styles.buttonSecondary : styles.buttonPrimary, pressed && styles.pressed]}>{icon ? <Icon name={icon} size={18} color={secondary ? C.lime : C.bg} /> : null}<Text style={[styles.buttonText, { color: secondary ? C.lime : C.bg }]}>{label}</Text></Pressable>;
}

export function ProgressBar({ value, color = C.lime }: { value: number; color?: string }) {
  return <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, value * 100))}%`, backgroundColor: color }]} /></View>;
}

export function Metric({ label, value, detail, color = C.text }: { label: string; value: string; detail?: string; color?: string }) {
  return <Card style={styles.metric}><Text style={styles.metricLabel}>{label}</Text><Text style={[styles.metricValue, { color }]}>{value}</Text>{detail ? <Text style={styles.metricDetail}>{detail}</Text> : null}</Card>;
}

export function CheckButton({ checked, onPress, color = C.lime }: { checked: boolean; onPress: () => void; color?: string }) {
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={onPress} style={[styles.check, checked ? { backgroundColor: color, borderColor: color } : null]}><Icon name={checked ? "checkmark" : "ellipse-outline"} size={16} color={checked ? C.bg : C.dim} /></Pressable>;
}

export const ui = {};

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: C.bg },
  scrollContent: { flexGrow: 1 },
  screen: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 20, gap: 22 },
  eyebrow: { color: C.lime, fontSize: 11, fontWeight: "800", letterSpacing: 1.7, textTransform: "uppercase" },
  title: { color: C.text, fontWeight: "800", letterSpacing: -0.8 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "700" },
  sectionAction: { color: C.lime, fontSize: 13, fontWeight: "700" },
  card: { backgroundColor: C.panel, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 16 },
  pill: { alignSelf: "flex-start", borderRadius: 99, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 5 },
  pillText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  button: { minHeight: 48, borderRadius: 15, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonPrimary: { backgroundColor: C.lime },
  buttonSecondary: { backgroundColor: C.limeSoft, borderWidth: 1, borderColor: C.lime + "66" },
  buttonText: { fontSize: 14, fontWeight: "800" },
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  progressTrack: { height: 7, backgroundColor: C.line, borderRadius: 10, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 10 },
  metric: { flex: 1, minHeight: 108, justifyContent: "space-between" },
  metricLabel: { color: C.muted, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.8 },
  metricValue: { fontSize: 27, fontWeight: "800", letterSpacing: -0.5 },
  metricDetail: { color: C.dim, fontSize: 12 },
  check: { width: 29, height: 29, borderRadius: 10, borderWidth: 1.5, borderColor: C.line, alignItems: "center", justifyContent: "center" },
});
