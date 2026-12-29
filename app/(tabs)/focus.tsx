import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionButton, C, Card, Eyebrow, Icon, Metric, Pill, ProgressBar, Screen, SectionTitle, Title, ui } from "@/components/ascend-ui";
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
    <View><Eyebrow>Focus</Eyebrow><Title>Earn your attention.</Title><Text style={styles.sub}>A calm timer for one useful thing. Credits are recorded by ASCEND’s reward rules, not by the timer itself.</Text></View>
    <Card style={styles.timerCard} accent={C.lime}><View style={styles.timerGlow}><Text style={styles.timer}>{minutes}:{secs}</Text><Text style={styles.timerLabel}>{running ? "in progress" : "ready when you are"}</Text></View><ProgressBar value={progress} /><Text style={styles.timerTask}>{next}</Text><View style={styles.timerActions}><ActionButton label={running ? "Pause" : "Start focus"} icon={running ? "pause" : "play"} onPress={() => setTimer((current) => toggleFocusTimer(current))} /><Pressable onPress={() => setTimer(() => resetFocusTimer())} style={styles.reset}><Icon name="refresh" color={C.muted} size={18} /><Text style={styles.resetText}>Reset</Text></Pressable></View></Card>
    <View style={styles.metrics}><Metric label="Available" value={`${credits}m`} detail="Time credits" color={C.amber} /><Metric label="Today" value={`${Math.round(progress * 25)}m`} detail="Focused so far" color={C.lime} /></View>
    <Card style={styles.gate}><View style={styles.gateIcon}><Icon name="lock-open-outline" color={C.lime} size={20} /></View><View style={styles.gateCopy}><Text style={styles.gateTitle}>Allowance gate</Text><Text style={styles.gateText}>Selected apps can be given an allowance later. Android permissions and device limits will always be explained first.</Text></View><Pill color={C.muted}>Not active</Pill></Card>
    <View><SectionTitle>Focus queue</SectionTitle><Card>{missions.filter((item) => !item.done).slice(0, 3).map((item, index) => <View key={item.id} style={styles.queueRow}><Text style={styles.queueIndex}>0{index + 1}</Text><Text style={styles.queueTitle}>{item.title}</Text><Text style={styles.queueTime}>25m</Text></View>)}</Card></View>
  </Screen>;
}

const styles = StyleSheet.create({ sub: { color: C.muted, fontSize: 14, lineHeight: 21, marginTop: 7 }, timerCard: { gap: 18, padding: 20 }, timerGlow: { alignItems: "center", paddingVertical: 8 }, timer: { color: C.text, fontSize: 58, fontWeight: "900", letterSpacing: -2 }, timerLabel: { color: C.muted, fontSize: 12, marginTop: 4 }, timerTask: { color: C.text, textAlign: "center", fontSize: 14, fontWeight: "700" }, timerActions: { flexDirection: "row", alignItems: "center", gap: 14 }, reset: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10 }, resetText: { color: C.muted, fontWeight: "700", fontSize: 12 }, metrics: { flexDirection: "row", gap: 9 }, gate: { flexDirection: "row", alignItems: "center", gap: 11 }, gateIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: C.limeSoft, alignItems: "center", justifyContent: "center" }, gateCopy: { flex: 1, gap: 4 }, gateTitle: { color: C.text, fontWeight: "800", fontSize: 13 }, gateText: { color: C.muted, fontSize: 11, lineHeight: 16 }, queueRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, queueIndex: { color: C.lime, fontSize: 11, fontWeight: "900" }, queueTitle: { color: C.text, flex: 1, fontSize: 13 }, queueTime: { color: C.muted, fontSize: 11 }, ...ui });
