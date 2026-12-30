import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionButton, C, Card, CheckButton, DayLine, Group, Metric, Screen, SectionTitle, Title } from "@/components/ascend-ui";
import { useAscend } from "@/lib/ascend-store";

export default function HomeScreen() {
  const { routines, missions, xp, credits, completeRoutine, toggleMission, hydrated } = useAscend();
  const completed = routines.filter((item) => item.status === "done").length;
  const next = routines.find((item) => item.status === "pending");
  const open = missions.filter((item) => !item.done);
  const greeting = useMemo(() => { const hour = new Date().getHours(); return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }, []);
  // Same curve as the core: level n starts at 50 * (n - 1) * n XP.
  let level = 1;
  while (xp >= 50 * level * (level + 1)) level++;
  return <Screen>
    <View style={styles.head}><Title>{greeting}, Jimmy</Title><Text style={styles.meta}>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</Text></View>
    <Card style={styles.today}>
      <View style={styles.countRow}><Text style={styles.count}>{completed}</Text><Text style={styles.countLabel}>of {routines.length} routines done</Text></View>
      <DayLine items={routines} />
      {next ? <View style={styles.next}><View style={styles.copy}><Text style={styles.nextTitle}>{next.title}</Text><Text style={styles.meta}>Next, {next.time}</Text></View><ActionButton label="Done" onPress={() => completeRoutine(next.id)} /></View>
        : <Text style={styles.meta}>{!hydrated ? "Opening your records…" : routines.length ? "Nothing left to do on today’s routines." : "Add a routine on the Daily tab."}</Text>}
    </Card>
    <View><SectionTitle action="All missions" onAction={() => router.push("/(tabs)/missions")}>Open missions</SectionTitle><Group>
      {open.slice(0, 3).map((mission, i) => <View key={mission.id} style={[styles.row, i > 0 && styles.divided]}><CheckButton label={mission.title} checked={false} onPress={() => toggleMission(mission.id)} /><Text style={styles.rowTitle}>{mission.title}</Text></View>)}
      {open.length === 0 ? <Text style={styles.empty}>No open missions. Capture one when something comes up.</Text> : null}
    </Group></View>
    <View style={styles.metrics}><Metric label="Level" value={`${level}`} detail={`${50 * level * (level + 1) - xp} XP to level ${level + 1}`} /><Metric label="Time credits" value={`${credits} min`} detail="Available" color={C.amber} /></View>
    <ActionButton label="Open today’s routines" secondary onPress={() => router.push("/(tabs)/daily")} />
  </Screen>;
}

const styles = StyleSheet.create({ head: { gap: 4 }, today: { gap: 16, padding: 18 }, countRow: { flexDirection: "row", alignItems: "baseline", gap: 10 }, count: { color: C.text, fontSize: 56, fontWeight: "700", fontVariant: ["tabular-nums"] }, countLabel: { color: C.muted, fontSize: 15 }, next: { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 14 }, copy: { flex: 1, gap: 3 }, meta: { color: C.muted, fontSize: 13 }, nextTitle: { color: C.text, fontSize: 17, fontWeight: "600" }, row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 6 }, divided: { borderTopWidth: 1, borderTopColor: C.line }, rowTitle: { flex: 1, color: C.text, fontSize: 15 }, empty: { color: C.muted, fontSize: 14, paddingVertical: 18 }, metrics: { flexDirection: "row", gap: 10 } });
