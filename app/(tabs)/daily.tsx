import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useState } from "react";
import { C, Card, CheckButton, DayLine, Group, Icon, Screen, SectionTitle, Title } from "@/components/ascend-ui";
import { useAscend, type ContextKey } from "@/lib/ascend-store";

const contexts: { key: ContextKey; label: string; icon: "home-outline" | "briefcase-outline" | "airplane-outline" | "bed-outline" }[] = [{ key: "home", label: "At home", icon: "home-outline" }, { key: "away", label: "Away", icon: "briefcase-outline" }, { key: "travel", label: "Travelling", icon: "airplane-outline" }, { key: "rest", label: "Rest day", icon: "bed-outline" }];

export default function DailyScreen() {
  const { routines, context, setContext, completeRoutine, excuseRoutine, addRoutine } = useAscend();
  const [showRoutineForm, setShowRoutineForm] = useState(false);
  const [routineDraft, setRoutineDraft] = useState("");
  const done = routines.filter((item) => item.status === "done").length;
  const now = new Date();
  // Three days either side of today.
  const week = [-3, -2, -1, 0, 1, 2, 3].map((offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const submitRoutine = () => {
    const title = routineDraft.trim();
    if (!title) return;
    addRoutine(title);
    setRoutineDraft("");
    setShowRoutineForm(false);
  };
  return <Screen>
    <Title>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</Title>
    <View style={styles.dateRail}>{week.map((day, i) => <View key={day.toISOString()} style={[styles.date, i === 3 && styles.dateActive]}><Text style={[styles.dateDay, i === 3 && styles.dateActiveText]}>{day.toLocaleDateString("en-GB", { weekday: "narrow" })}</Text><Text style={[styles.dateNum, i === 3 && styles.dateActiveText]}>{day.getDate()}</Text></View>)}</View>
    <View><SectionTitle>Where are you today?</SectionTitle><View style={styles.contexts}>{contexts.map((item) => <Pressable accessibilityRole="button" accessibilityState={{ selected: context === item.key }} key={item.key} onPress={() => setContext(item.key)} style={({ pressed }) => [styles.context, context === item.key && styles.contextActive, pressed && { opacity: 0.72 }]}><Icon name={item.icon} size={16} color={context === item.key ? C.violet : C.muted} /><Text style={[styles.contextText, context === item.key && { color: C.text }]}>{item.label}</Text></Pressable>)}</View></View>
    <View style={styles.summary}><Text style={styles.summaryText}>{done} of {routines.length} done</Text><DayLine items={routines} /></View>
    <View><SectionTitle action={showRoutineForm ? "Close" : "Add routine"} onAction={() => setShowRoutineForm((value) => !value)}>Routines</SectionTitle>
      {showRoutineForm ? <View style={styles.field}><Text style={styles.summaryText}>Routine name</Text><Card style={styles.form}><TextInput accessibilityLabel="Routine name" value={routineDraft} onChangeText={setRoutineDraft} onSubmitEditing={submitRoutine} style={styles.input} returnKeyType="done" /><Pressable accessibilityRole="button" onPress={submitRoutine} style={({ pressed }) => [styles.add, pressed && { opacity: 0.72 }]}><Text style={styles.addText}>Save</Text></Pressable></Card></View> : null}
      <Group>{routines.map((routine, i) => <View key={routine.id} style={[styles.row, i > 0 && styles.divided]}>
        <Text style={styles.time}>{routine.time}</Text>
        <View style={styles.copy}><Text style={[styles.routineTitle, routine.status === "done" && styles.struck]}>{routine.title}</Text><Text style={[styles.meta, routine.status === "excused" && { color: C.amber }]}>{routine.status === "excused" ? "Not applicable today" : routine.category}</Text>
          {routine.status === "pending" ? <Pressable accessibilityRole="button" hitSlop={10} onPress={() => excuseRoutine(routine.id)} style={({ pressed }) => pressed && { opacity: 0.72 }}><Text style={styles.skip}>Not today</Text></Pressable> : null}</View>
        <CheckButton label={routine.title} checked={routine.status === "done"} onPress={() => routine.status === "pending" ? completeRoutine(routine.id) : undefined} />
      </View>)}
      {routines.length === 0 ? <Text style={styles.empty}>No routines yet. Add one you want to repeat each day.</Text> : null}</Group></View>
  </Screen>;
}

const styles = StyleSheet.create({ dateRail: { flexDirection: "row", justifyContent: "space-between" }, date: { width: 42, paddingVertical: 9, borderRadius: 12, alignItems: "center", gap: 4 }, dateActive: { backgroundColor: C.violet }, dateNum: { color: C.text, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] }, dateDay: { color: C.dim, fontSize: 12 }, dateActiveText: { color: C.bg }, contexts: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, context: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 12, backgroundColor: C.panel, paddingHorizontal: 13 }, contextActive: { backgroundColor: C.violetSoft }, contextText: { color: C.muted, fontSize: 14 }, summary: { gap: 8 }, summaryText: { color: C.muted, fontSize: 13 }, field: { gap: 6, marginBottom: 10 }, form: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8 }, input: { flex: 1, color: C.text, minHeight: 44, paddingHorizontal: 10, fontSize: 15 }, add: { backgroundColor: C.violet, borderRadius: 10, minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }, addText: { color: C.bg, fontWeight: "700", fontSize: 14 }, row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }, divided: { borderTopWidth: 1, borderTopColor: C.line }, time: { width: 44, color: C.dim, fontSize: 13, fontVariant: ["tabular-nums"] }, copy: { flex: 1, gap: 4, alignItems: "flex-start" }, routineTitle: { color: C.text, fontSize: 16 }, struck: { color: C.muted, textDecorationLine: "line-through" }, meta: { color: C.muted, fontSize: 13 }, skip: { color: C.violet, fontSize: 13, fontWeight: "600", paddingTop: 4 }, empty: { color: C.muted, fontSize: 14, paddingVertical: 18 } });
