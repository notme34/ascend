import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionButton, C, Card, Eyebrow, Icon, Metric, Pill, Screen, SectionTitle, Title, ui } from "@/components/ascend-ui";
import { useAscend } from "@/lib/ascend-store";

const content: Record<string, { title: string; eyebrow: string; intro: string; icon: "school-outline" | "book-outline" | "barbell-outline" | "nutrition-outline" | "wallet-outline" | "analytics-outline" | "sparkles-outline" | "settings-outline"; color: string; items: string[]; action: string }> = {
  learning: { eyebrow: "Learn", title: "Build understanding.", intro: "A focused place for subjects, review queues, flashcards, and confidence — without turning learning into a race.", icon: "school-outline", color: C.blue, items: ["Review queue is ready for your next cards", "Subjects and topics stay local", "Spaced repetition will be ASCEND-owned and testable"], action: "Complete one review" },
  reading: { eyebrow: "Read", title: "Stay with the page.", intro: "Track books, reading sessions, notes, highlights, and your own summaries offline.", icon: "book-outline", color: C.amber, items: ["Add a book while offline", "Resume from your last position", "Import and reading metadata remain user-controlled"], action: "Log 10 pages" },
  fitness: { eyebrow: "Fitness", title: "Move with context.", intro: "Plans, workouts, recovery check-ins, and exercise history designed around what your body and schedule can do today.", icon: "barbell-outline", color: C.coral, items: ["Workout plans and session history", "Recovery is part of the record", "No automatic intensity escalation"], action: "Log a light session" },
  nutrition: { eyebrow: "Nutrition", title: "Notice, don’t punish.", intro: "A simple food journal for awareness. ASCEND never turns food into exercise debt or prescribes calorie deficits.", icon: "nutrition-outline", color: C.lime, items: ["Record meals and notes", "Optional patterns in weekly review", "No burn-off or compensation language"], action: "Log a meal" },
  finance: { eyebrow: "Finance", title: "See the shape of it.", intro: "Record expenses, budgets, categories, and financial awareness without pretending to be a bank.", icon: "wallet-outline", color: C.amber, items: ["Money stored as exact minor units", "Budgets and category totals", "No bank connection in this build"], action: "Record an expense" },
  insights: { eyebrow: "Insights", title: "Patterns, not judgement.", intro: "Weekly reviews connect routines, missions, learning, reading, movement, screen time, and expenses without double-counting.", icon: "analytics-outline", color: C.blue, items: ["Eligible versus completed routines", "Transparent XP and Time Credit events", "Plain-language explanations for every metric"], action: "Refresh review" },
  assistant: { eyebrow: "Assistant", title: "A helpful layer, not the boss.", intro: "The assistant can explain and suggest from your records. It cannot silently complete routines, change balances, or spend credits.", icon: "sparkles-outline", color: C.lime, items: ["Works without a model using deterministic fallbacks", "Local model can be added later", "Memory is inspectable, editable, and deletable"], action: "Suggest one next step" },
  settings: { eyebrow: "Settings", title: "Your rules, your records.", intro: "Configure privacy, reminders, day boundaries, units, backups, and local AI choices.", icon: "settings-outline", color: C.muted, items: ["Timezone and day-start preference", "Quiet hours and reminder intensity", "Export, restore, and delete controls"], action: "Save local preference" },
};

export default function ModuleScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const module = content[slug ?? ""] ?? content.insights;
  const { moduleStats, xp, credits, recordModuleEvent } = useAscend();
  const [feedback, setFeedback] = useState("");

  const handleAction = () => {
    if (slug === "learning") { recordModuleEvent("reviews", 1, "Learning review"); setFeedback("Review recorded. Your next due card can wait until it is useful."); return; }
    if (slug === "reading") { recordModuleEvent("pagesRead", 10, "Reading session"); setFeedback("Ten pages added to your local reading history."); return; }
    if (slug === "fitness") { recordModuleEvent("workouts", 1, "Light workout"); setFeedback("Light session recorded. Recovery remains part of the plan."); return; }
    if (slug === "nutrition") { recordModuleEvent("meals", 1, "Food journal entry"); setFeedback("Meal noted without creating exercise debt."); return; }
    if (slug === "finance") { recordModuleEvent("expenses", 1, "Expense recorded"); setFeedback("Expense recorded locally. Add exact amount and category in the finance workflow next."); return; }
    if (slug === "assistant") { setFeedback("Try the next small step: complete the routine that takes less than two minutes."); return; }
    if (slug === "settings") { setFeedback("Local preferences are ready for the settings workflow."); return; }
    setFeedback("Weekly review refreshed from the current local records.");
  };

  return <Screen>
    <Pressable onPress={() => router.back()} style={styles.back}><Icon name="arrow-back" color={C.muted} size={18} /><Text style={styles.backText}>Back to system</Text></Pressable>
    <View style={styles.heading}><View style={[styles.icon, { backgroundColor: module.color + "18", borderColor: module.color + "55" }]}><Icon name={module.icon} color={module.color} size={24} /></View><Eyebrow>{module.eyebrow}</Eyebrow><Title>{module.title}</Title><Text style={styles.intro}>{module.intro}</Text></View>
    <View style={styles.metrics}><Metric label="XP" value={xp.toLocaleString()} detail="Shared reward ledger" color={C.lime} /><Metric label="Credits" value={`${credits}m`} detail="Available balance" color={C.amber} /></View>
    {slug === "learning" ? <Card><Text style={styles.statValue}>{moduleStats.reviews}</Text><Text style={styles.statLabel}>reviews recorded in this device</Text></Card> : null}
    {slug === "reading" ? <Card><Text style={styles.statValue}>{moduleStats.pagesRead}</Text><Text style={styles.statLabel}>pages logged · Atomic Habits</Text></Card> : null}
    {slug === "fitness" ? <Card><Text style={styles.statValue}>{moduleStats.workouts}</Text><Text style={styles.statLabel}>sessions logged with recovery in mind</Text></Card> : null}
    {slug === "nutrition" ? <Card><Text style={styles.statValue}>{moduleStats.meals}</Text><Text style={styles.statLabel}>meals noted without judgement</Text></Card> : null}
    {slug === "finance" ? <Card><Text style={styles.statValue}>{moduleStats.expenses}</Text><Text style={styles.statLabel}>local expense records started</Text></Card> : null}
    <View><SectionTitle>What belongs here</SectionTitle>{module.items.map((item) => <Card key={item} style={styles.item}><Icon name="checkmark-circle-outline" color={module.color} size={19} /><Text style={styles.itemText}>{item}</Text></Card>)}</View>
    {feedback ? <Card style={styles.feedback}><Icon name="sparkles-outline" color={C.lime} size={19} /><Text style={styles.feedbackText}>{feedback}</Text></Card> : null}
    <Card style={styles.status}><Pill color={module.color} filled>Local-first</Pill><Text style={styles.statusText}>This domain shares ASCEND’s local store and transparent reward rules. Deeper records, imports, and native integrations remain staged behind this boundary.</Text></Card>
    <ActionButton label={module.action} icon="arrow-forward" onPress={handleAction} />
  </Screen>;
}

const styles = StyleSheet.create({ back: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 6 }, backText: { color: C.muted, fontSize: 13, fontWeight: "700" }, heading: { gap: 10 }, icon: { width: 52, height: 52, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center", marginBottom: 4 }, intro: { color: C.muted, fontSize: 15, lineHeight: 23, marginTop: 2 }, metrics: { flexDirection: "row", gap: 9 }, item: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 9, paddingVertical: 14 }, itemText: { color: C.text, flex: 1, fontSize: 13, lineHeight: 19 }, statValue: { color: C.lime, fontSize: 31, fontWeight: "900" }, statLabel: { color: C.muted, fontSize: 12, marginTop: 5 }, feedback: { flexDirection: "row", alignItems: "flex-start", gap: 10, backgroundColor: C.limeSoft, borderColor: C.lime + "33" }, feedbackText: { color: C.text, flex: 1, fontSize: 12, lineHeight: 18 }, status: { gap: 11, backgroundColor: C.panelRaised }, statusText: { color: C.muted, fontSize: 12, lineHeight: 19 }, ...ui });
