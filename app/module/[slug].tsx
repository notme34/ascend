import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionButton, C, Group, Icon, Metric, Screen, SectionTitle, Title } from "@/components/ascend-ui";
import { useAscend } from "@/lib/ascend-store";

const content: Record<string, { title: string; intro: string; icon: "school-outline" | "book-outline" | "barbell-outline" | "nutrition-outline" | "wallet-outline" | "analytics-outline" | "sparkles-outline" | "settings-outline"; items: string[]; action: string }> = {
  learning: { title: "Learn", intro: "A focused place for subjects, review queues, flashcards, and confidence, without turning learning into a race.", icon: "school-outline", items: ["Review queue is ready for your next cards", "Subjects and topics stay local", "Spaced repetition will be ASCEND-owned and testable"], action: "Complete one review" },
  reading: { title: "Read", intro: "Track books, reading sessions, notes, highlights, and your own summaries offline.", icon: "book-outline", items: ["Add a book while offline", "Resume from your last position", "Import and reading metadata remain user-controlled"], action: "Log 10 pages" },
  fitness: { title: "Fitness", intro: "Plans, workouts, recovery check-ins, and exercise history designed around what your body and schedule can do today.", icon: "barbell-outline", items: ["Workout plans and session history", "Recovery is part of the record", "No automatic intensity escalation"], action: "Log a light session" },
  nutrition: { title: "Nutrition", intro: "A simple food journal for awareness. ASCEND never turns food into exercise debt or prescribes calorie deficits.", icon: "nutrition-outline", items: ["Record meals and notes", "Optional patterns in weekly review", "No burn-off or compensation language"], action: "Log a meal" },
  finance: { title: "Finance", intro: "Record expenses, budgets, categories, and financial awareness without pretending to be a bank.", icon: "wallet-outline", items: ["Money stored as exact minor units", "Budgets and category totals", "No bank connection in this build"], action: "Record an expense" },
  insights: { title: "Insights", intro: "Weekly reviews connect routines, missions, learning, reading, movement, screen time, and expenses without double-counting.", icon: "analytics-outline", items: ["Eligible versus completed routines", "Transparent XP and Time Credit events", "Plain-language explanations for every metric"], action: "Refresh review" },
  assistant: { title: "Assistant", intro: "The assistant can explain and suggest from your records. It cannot silently complete routines, change balances, or spend credits.", icon: "sparkles-outline", items: ["Works without a model using deterministic fallbacks", "Local model can be added later", "Memory is inspectable, editable, and deletable"], action: "Suggest one next step" },
  settings: { title: "Settings", intro: "Configure privacy, reminders, day boundaries, units, backups, and local AI choices.", icon: "settings-outline", items: ["Timezone and day-start preference", "Quiet hours and reminder intensity", "Export, restore, and delete controls"], action: "Save local preference" },
};

export default function ModuleScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const module = content[slug ?? ""] ?? content.insights;
  const { moduleStats, xp, credits, recordModuleEvent } = useAscend();
  const [feedback, setFeedback] = useState("");

  const count = slug === "learning" ? { value: moduleStats.reviews, label: "reviews recorded on this device" }
    : slug === "reading" ? { value: moduleStats.pagesRead, label: "pages logged" }
    : slug === "fitness" ? { value: moduleStats.workouts, label: "sessions logged with recovery in mind" }
    : slug === "nutrition" ? { value: moduleStats.meals, label: "meals noted without judgement" }
    : slug === "finance" ? { value: moduleStats.expenses, label: "local expense records started" }
    : null;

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
    <Pressable accessibilityRole="button" onPress={() => router.back()} style={({ pressed }) => [styles.back, pressed && { opacity: 0.72 }]}><Icon name="arrow-back" color={C.muted} size={18} /><Text style={styles.backText}>Back</Text></Pressable>
    <View style={styles.heading}><Title>{module.title}</Title><Text style={styles.intro}>{module.intro}</Text></View>
    <ActionButton label={module.action} onPress={handleAction} />
    {feedback ? <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text> : null}
    {count ? <View style={styles.stat}><Text style={styles.statValue}>{count.value}</Text><Text style={styles.statLabel}>{count.label}</Text></View> : null}
    <View><SectionTitle>What belongs here</SectionTitle><Group>{module.items.map((item, i) => <View key={item} style={[styles.item, i > 0 && styles.divided]}><Text style={styles.itemText}>{item}</Text></View>)}</Group></View>
    <View style={styles.metrics}><Metric label="XP" value={xp.toLocaleString()} detail="Shared reward ledger" /><Metric label="Credits" value={`${credits} min`} detail="Available balance" color={C.amber} /></View>
    <Text style={styles.status}>This domain shares ASCEND’s local store and transparent reward rules. Deeper records, imports, and native integrations remain staged behind this boundary.</Text>
  </Screen>;
}

const styles = StyleSheet.create({ back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 7, minHeight: 44 }, backText: { color: C.muted, fontSize: 14 }, heading: { gap: 8 }, intro: { color: C.muted, fontSize: 15, lineHeight: 23 }, feedback: { color: C.text, fontSize: 14, lineHeight: 21 }, stat: { flexDirection: "row", alignItems: "baseline", gap: 10 }, statValue: { color: C.text, fontSize: 40, fontWeight: "700", fontVariant: ["tabular-nums"] }, statLabel: { color: C.muted, fontSize: 14, flex: 1 }, item: { minHeight: 52, justifyContent: "center", paddingVertical: 12 }, divided: { borderTopWidth: 1, borderTopColor: C.line }, itemText: { color: C.text, fontSize: 15, lineHeight: 21 }, metrics: { flexDirection: "row", gap: 10 }, status: { color: C.muted, fontSize: 13, lineHeight: 19 } });
