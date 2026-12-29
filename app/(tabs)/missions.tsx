import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ActionButton, C, Card, CheckButton, Eyebrow, Pill, Screen, SectionTitle, Title, ui } from "@/components/ascend-ui";
import { useAscend } from "@/lib/ascend-store";

export default function MissionsScreen() {
  const { missions, toggleMission, addMission } = useAscend();
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  const open = missions.filter((item) => !item.done).length;
  const visibleMissions = missions.filter((item) => filter === "all" || (filter === "open" ? !item.done : item.done));
  const submit = () => { const title = draft.trim(); if (!title) return; addMission(title); setDraft(""); };
  return <Screen>
    <View><Eyebrow>Missions</Eyebrow><Title>Make progress visible.</Title><Text style={styles.sub}>{open} open mission{open === 1 ? "" : "s"} · flexible enough for real life.</Text></View>
    <Card style={styles.capture}><TextInput value={draft} onChangeText={setDraft} onSubmitEditing={submit} placeholder="What would make today easier?" placeholderTextColor={C.dim} style={styles.input} returnKeyType="done" /><Pressable onPress={submit} style={styles.add}><Text style={styles.addText}>Add</Text></Pressable></Card>
    <View><SectionTitle action={`${filter === "all" ? "All" : filter === "open" ? "Open" : "Done"} · tap`} onAction={() => setFilter((current) => current === "all" ? "open" : current === "open" ? "done" : "all")}>Today’s missions</SectionTitle>{visibleMissions.map((mission) => <Card key={mission.id} style={styles.mission}><CheckButton checked={mission.done} onPress={() => toggleMission(mission.id)} color={C.lime} /><View style={styles.missionCopy}><Text style={[styles.missionTitle, mission.done && styles.struck]}>{mission.title}</Text><View style={styles.meta}><Pill color={mission.priority === "high" ? C.coral : mission.priority === "medium" ? C.amber : C.muted}>{mission.priority}</Pill><Text style={styles.tag}>{mission.tag}</Text></View></View><Text style={styles.menu}>•••</Text></Card>)}{visibleMissions.length === 0 ? <Text style={styles.empty}>Nothing in this filter yet.</Text> : null}</View>
    <Card style={styles.rule}><Text style={styles.ruleTitle}>Mission rule</Text><Text style={styles.ruleText}>Completion can update goals and eligible rewards, but ASCEND never silently changes a deadline or a protected record.</Text></Card>
    <ActionButton label="Cycle mission view" icon="swap-vertical-outline" secondary onPress={() => setFilter((current) => current === "all" ? "open" : current === "open" ? "done" : "all")} />
  </Screen>;
}

const styles = StyleSheet.create({ sub: { color: C.muted, fontSize: 14, marginTop: 7 }, capture: { padding: 8, flexDirection: "row", alignItems: "center", gap: 8 }, input: { flex: 1, color: C.text, fontSize: 14, paddingHorizontal: 10, minHeight: 42 }, add: { backgroundColor: C.lime, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 }, addText: { color: C.bg, fontWeight: "900", fontSize: 12 }, mission: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 9, paddingVertical: 14 }, missionCopy: { flex: 1, gap: 8 }, missionTitle: { color: C.text, fontSize: 14, fontWeight: "700", lineHeight: 19 }, struck: { color: C.muted, textDecorationLine: "line-through" }, meta: { flexDirection: "row", alignItems: "center", gap: 9 }, tag: { color: C.muted, fontSize: 11 }, menu: { color: C.dim, fontSize: 15, letterSpacing: 2 }, empty: { color: C.muted, fontSize: 13, paddingVertical: 12 }, rule: { backgroundColor: C.limeSoft, borderColor: C.lime + "33", gap: 7 }, ruleTitle: { color: C.lime, fontSize: 12, fontWeight: "900", textTransform: "uppercase", letterSpacing: 1 }, ruleText: { color: C.muted, fontSize: 12, lineHeight: 18 }, ...ui });
