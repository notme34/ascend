import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionButton, C, Card, Icon, Metric, Pill, ProgressBar, Screen, SectionTitle, Title, ui } from "@/components/ascend-ui";
import { initialFocusTimer, resetFocusTimer, tickFocusTimer, toggleFocusTimer } from "@/lib/ascend-domain";
import { useAscend } from "@/lib/ascend-store";

export default function FocusScreen() {
  const { credits, missions } = useAscend();
  const [timer, setTimer] = useState(initialFocusTimer);
  const { seconds, running } = timer;
  useEffect(() => { if (!running) return; const id = setInterval(() => setTimer((current) => tickFocusTimer(current)), 1000); return () => clearInterval(id); }, [running]);
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const secs = (seconds % 60).toString().padStart(2, "0");
  const progress = 1 - seconds / (25 * 60);
  const next = useMemo(() => missions.find((item) => !item.done)?.title ?? "Choose a small focus block", [missions]);
  return <Screen>
    <View><Title>Focus</Title><Text style={styles.sub}>One useful thing, 25 minutes. The timer does not earn credits.</Text></View>
    <Card style={styles.timerCard}><View style={styles.timerGlow}><Text style={styles.timer}>{minutes}:{secs}</Text><Text style={styles.timerLabel}>{running ? "in progress" : "ready when you are"}</Text></View><ProgressBar value={progress} /><Text style={styles.timerTask}>{next}</Text><View style={styles.timerActions}><ActionButton label={running ? "Pause" : "Start focus"} icon={running ? "pause" : "play"} onPress={() => setTimer((current) => toggleFocusTimer(current))} /><Pressable accessibilityRole="button" onPress={() => setTimer(() => resetFocusTimer())} style={styles.reset}><Icon name="refresh" color={C.muted} size={18} /><Text style={styles.resetText}>Reset</Text></Pressable></View></Card>
    <View style={styles.metrics}><Metric label="Available" value={`${credits}m`} detail="Time credits" color={C.amber} /><Metric label="This session" value={`${Math.floor(progress * 25)}m`} detail="Focused so far" /></View>
    <Card style={styles.gate}><View style={styles.gateIcon}><Icon name="lock-open-outline" color={C.violet} size={20} /></View><View style={styles.gateCopy}><Text style={styles.gateTitle}>Allowance gate</Text><Text style={styles.gateText}>Selected apps can be given an allowance later. Android permissions and device limits will always be explained first.</Text></View><Pill>Not active</Pill></Card>
    <View><SectionTitle>Focus queue</SectionTitle><Card>{missions.filter((item) => !item.done).slice(0, 3).map((item, index) => <View key={item.id} style={styles.queueRow}><Text style={styles.queueIndex}>{index + 1}</Text><Text style={styles.queueTitle}>{item.title}</Text><Text style={styles.queueTime}>25m</Text></View>)}</Card></View>
  </Screen>;
}

const styles = StyleSheet.create({ sub: { color: C.muted, fontSize: 14, lineHeight: 21, marginTop: 7 }, timerCard: { gap: 18, padding: 20 }, timerGlow: { alignItems: "center", paddingVertical: 8 }, timer: { color: C.text, fontSize: 58, fontWeight: "700", letterSpacing: -2, fontVariant: ["tabular-nums"] }, timerLabel: { color: C.muted, fontSize: 12, marginTop: 4 }, timerTask: { color: C.text, textAlign: "center", fontSize: 14, fontWeight: "700" }, timerActions: { flexDirection: "row", alignItems: "center", gap: 14 }, reset: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, minHeight: 44 }, resetText: { color: C.muted, fontWeight: "700", fontSize: 12 }, metrics: { flexDirection: "row", gap: 9 }, gate: { flexDirection: "row", alignItems: "center", gap: 11 }, gateIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: C.violetSoft, alignItems: "center", justifyContent: "center" }, gateCopy: { flex: 1, gap: 4 }, gateTitle: { color: C.text, fontWeight: "800", fontSize: 13 }, gateText: { color: C.muted, fontSize: 13, lineHeight: 19 }, queueRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, queueIndex: { color: C.violet, fontSize: 13, fontWeight: "700" }, queueTitle: { color: C.text, flex: 1, fontSize: 13 }, queueTime: { color: C.muted, fontSize: 13 }, ...ui });
