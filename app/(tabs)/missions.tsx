import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { C, Card, CheckButton, Group, Screen, Title } from "@/components/ascend-ui";
import { useAscend } from "@/lib/ascend-store";

export default function MissionsScreen() {
  const { missions, toggleMission, addMission } = useAscend();
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  const open = missions.filter((item) => !item.done).length;
  const visibleMissions = missions.filter((item) => filter === "all" || (filter === "open" ? !item.done : item.done));
  const submit = () => { const title = draft.trim(); if (!title) return; addMission(title); setDraft(""); };
  return <Screen>
    <View><Title>Missions</Title><Text style={styles.sub}>{open} open</Text></View>
    <View style={styles.field}><Text style={styles.label}>New mission</Text><Card style={styles.capture}><TextInput accessibilityLabel="New mission" value={draft} onChangeText={setDraft} onSubmitEditing={submit} style={styles.input} returnKeyType="done" /><Pressable accessibilityRole="button" onPress={submit} style={({ pressed }) => [styles.add, pressed && { opacity: 0.72 }]}><Text style={styles.addText}>Add</Text></Pressable></Card></View>
    <View style={styles.filters}>{(["all", "open", "done"] as const).map((key) => <Pressable accessibilityRole="button" accessibilityState={{ selected: filter === key }} key={key} onPress={() => setFilter(key)} style={({ pressed }) => [styles.filter, filter === key && styles.filterActive, pressed && { opacity: 0.72 }]}><Text style={[styles.filterText, filter === key && { color: C.text }]}>{key === "all" ? "All" : key === "open" ? "Open" : "Done"}</Text></Pressable>)}</View>
    <Group>{visibleMissions.map((mission, i) => <View key={mission.id} style={[styles.row, i > 0 && styles.divided]}><CheckButton label={mission.title} checked={mission.done} onPress={() => toggleMission(mission.id)} /><View style={styles.copy}><Text style={[styles.title, mission.done && styles.struck]}>{mission.title}</Text><Text style={styles.meta}><Text style={{ color: mission.priority === "high" ? C.coral : mission.priority === "medium" ? C.amber : C.muted }}>{mission.priority === "high" ? "High" : mission.priority === "medium" ? "Medium" : "Low"} priority</Text>, {mission.tag}</Text></View></View>)}
      {visibleMissions.length === 0 ? <Text style={styles.empty}>{filter === "done" ? "Nothing finished yet." : "Nothing here. Add one above."}</Text> : null}</Group>
  </Screen>;
}

const styles = StyleSheet.create({ field: { gap: 6 }, label: { color: C.muted, fontSize: 13 }, sub: { color: C.muted, fontSize: 14, marginTop: 4 }, capture: { padding: 8, flexDirection: "row", alignItems: "center", gap: 8 }, input: { flex: 1, color: C.text, fontSize: 15, paddingHorizontal: 10, minHeight: 44 }, add: { backgroundColor: C.violet, borderRadius: 10, minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }, addText: { color: C.bg, fontWeight: "700", fontSize: 14 }, filters: { flexDirection: "row", gap: 8 }, filter: { minHeight: 44, minWidth: 72, alignItems: "center", justifyContent: "center", borderRadius: 12 }, filterActive: { backgroundColor: C.violetSoft }, filterText: { color: C.muted, fontSize: 14, fontWeight: "600" }, row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 12 }, divided: { borderTopWidth: 1, borderTopColor: C.line }, copy: { flex: 1, gap: 4 }, title: { color: C.text, fontSize: 16, lineHeight: 22 }, struck: { color: C.muted, textDecorationLine: "line-through" }, meta: { color: C.muted, fontSize: 13 }, empty: { color: C.muted, fontSize: 14, paddingVertical: 18 } });
