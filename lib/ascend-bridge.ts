/**
 * Maps the SQLite core onto the shapes the existing screens already use.
 * No React or React Native imports, so it can be tested in Node.
 */
import { appendEvent, Context, today } from "./core/core/events";
import { migrate } from "./core/core/migrations";
import { award, balance, RewardRules } from "./core/features/rewards/rewards";
import { routineCommands } from "./core/features/routines/routines";
import { dayList } from "./core/features/routines/day";
import { taskCommands } from "./core/features/tasks/tasks";
import { initialState, type ContextKey, type Mission, type PersistedState, type Routine } from "./ascend-domain";

/** The amounts this app already paid: module action 10/2, routine 20/5, mission 30/8. */
export const APP_RULES: RewardRules = {
  version: 100,
  award: { 1: { xp: 10, time_minutes: 2 }, 2: { xp: 20, time_minutes: 5 }, 3: { xp: 30, time_minutes: 8 } },
  completionWindowDays: 1,
  dailyMinuteCap: 120,
};

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const PRIORITY = { low: 1, medium: 2, high: 3 } as const;
type Details = Pick<Routine, "category" | "time" | "contextSensitive">;

export function createBridge(ctx: Context, legacyRaw: string | null) {
  migrate(ctx.db);
  initialise(ctx, legacyRaw);
  const { db } = ctx;
  const routines = routineCommands(ctx, APP_RULES);
  const tasks = taskCommands(ctx, APP_RULES);
  const meta = (key: string) => db.first<{ value: string }>("SELECT value FROM meta WHERE key=?", [key])?.value;

  return {
    snapshot(): PersistedState {
      const details = new Map(db.all<{ setting_key: string; setting_value: string }>(
        "SELECT setting_key,setting_value FROM module_preference WHERE module_key='app.routine'",
      ).map((r) => [r.setting_key, JSON.parse(r.setting_value) as Details]));
      const today_ = dayList(ctx).map((item): Routine => ({
        id: item.id, title: item.title, status: item.status,
        ...(details.get(item.routineId) ?? { category: "Personal", time: "12:00" }),
      })).sort((a, b) => a.time.localeCompare(b.time));
      // As before, missions stay in the list whether open or done.
      tasks.listForDay();
      const missions = db.all<{ id: string; title: string; tag: string; priority: number; status: string }>(
        `SELECT o.id,o.title_snapshot AS title,t.category AS tag,o.priority_snapshot AS priority,o.status
         FROM task_occurrence o JOIN task t ON t.id=o.task_id
         WHERE t.archived_on IS NULL AND o.status IN ('pending','done')
         ORDER BY t.created_at DESC,t.rowid DESC`,
      ).map((m): Mission => ({
        id: m.id, title: m.title, tag: m.tag, done: m.status === "done",
        priority: m.priority >= 3 ? "high" : m.priority === 2 ? "medium" : "low",
      }));
      const events = db.all<{ key: string; label: string; xp: number; credits: number; at: string }>(
        `SELECT l.source_id || ':' || e.seq AS key, e.type AS label,
           SUM(CASE WHEN l.currency='xp' THEN l.amount ELSE 0 END) AS xp,
           SUM(CASE WHEN l.currency='time_minutes' THEN l.amount ELSE 0 END) AS credits, e.occurred_at AS at
         FROM ledger_entry l JOIN domain_event e ON e.seq=l.event_seq GROUP BY e.seq ORDER BY e.seq`);
      return {
        routines: today_,
        missions,
        context: (meta("app.context") as ContextKey | undefined) ?? "home",
        xp: balance(db, "xp"),
        credits: balance(db, "time_minutes"),
        rewardEvents: events,
        moduleStats: { ...initialState.moduleStats, ...JSON.parse(meta("app.moduleStats") ?? "{}") },
      };
    },

    completeRoutine: (id: string) => routines.complete(id),
    excuseRoutine: (id: string) => routines.excuse(id, "Not applicable today"),

    async toggleMission(id: string) {
      const row = db.first<{ status: string }>("SELECT status FROM task_occurrence WHERE id=?", [id]);
      return row?.status === "done" ? tasks.undo(id) : tasks.complete(id);
    },

    addMission: (title: string) => tasks.create({
      title, category: "Inbox", priority: PRIORITY.medium, difficulty: 3,
      recurrence: { kind: "once", startDate: today(ctx) },
    }),

    async addRoutine(title: string, time = "12:00", category = "Personal") {
      const result = await routines.create({ title, difficulty: 2, weekdays: EVERY_DAY });
      if (result.ok && result.id) saveDetails(ctx, result.id, { time, category });
      return result;
    },

    setContext(context: ContextKey) {
      setMeta(ctx, "app.context", context);
    },

    recordModuleEvent(kind: keyof PersistedState["moduleStats"], amount: number, label: string) {
      db.transaction(() => {
        const stats = { ...initialState.moduleStats, ...JSON.parse(meta("app.moduleStats") ?? "{}") };
        stats[kind] += amount;
        setMeta(ctx, "app.moduleStats", JSON.stringify(stats));
        const source = `module:${kind}:${ctx.newId()}`;
        const seq = appendEvent(ctx, "app.module_recorded", source, { kind, amount, label });
        award(db, APP_RULES, seq, source, 0, 1);
      });
    },
  };
}

function setMeta(ctx: Context, key: string, value: string) {
  ctx.db.run("INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, value]);
}

function saveDetails(ctx: Context, routineId: string, details: Details) {
  ctx.db.run(
    `INSERT OR REPLACE INTO module_preference(module_key,setting_key,setting_value,updated_at) VALUES ('app.routine',?,?,?)`,
    [routineId, JSON.stringify(details), ctx.clock.now().toISOString()]);
}

/**
 * Runs once. Brings over what the AsyncStorage version saved, or adds the starter routines.
 * The stored original is never changed, and a copy is kept in legacy_backup.
 */
function initialise(ctx: Context, legacyRaw: string | null) {
  const { db } = ctx;
  if (db.first("SELECT 1 AS x FROM meta WHERE key='app.initialised'")) return;
  // Saved first and on its own, so the copy survives a failed import.
  if (legacyRaw !== null) db.run("INSERT OR REPLACE INTO legacy_backup VALUES ('ascend.local.v1',?)", [legacyRaw]);
  const saved = legacyRaw === null ? null : (JSON.parse(legacyRaw) as Partial<PersistedState>);
  const now = ctx.clock.now().toISOString();
  const date = today(ctx);

  db.transaction(() => {
    const routines = saved?.routines ?? initialState.routines.map((r) => ({ ...r, status: "pending" as const }));
    for (const r of routines) {
      const id = ctx.newId();
      db.run("INSERT INTO routine(id,title,difficulty) VALUES (?,?,2)", [id, r.title.trim() || "Routine"]);
      db.run("INSERT INTO schedule_version VALUES (?,?,127)", [id, date]);
      saveDetails(ctx, id, { time: r.time, category: r.category, contextSensitive: r.contextSensitive });
      // Already paid for in the imported balance, so no new reward.
      db.run("INSERT INTO occurrence(id,routine_id,local_date,status) VALUES (?,?,?,?)",
        [`${id}:${date}`, id, date, r.status === "done" || r.status === "excused" ? r.status : "pending"]);
    }

    const rewarded = new Set((saved?.rewardEvents ?? []).map((e) => e.key));
    // Oldest first, so the newest stays at the top of the list.
    for (const m of [...(saved?.missions ?? [])].reverse()) {
      const id = ctx.newId();
      const priority = PRIORITY[m.priority] ?? 2;
      const title = m.title.trim() || "Mission";
      db.run(`INSERT INTO task(id,title,category,priority,difficulty,reward_eligible,created_at) VALUES (?,?,?,?,3,?,?)`,
        [id, title, m.tag || "Inbox", priority, Number(!rewarded.has(`mission:${m.id}:done`)), now]);
      db.run(`INSERT INTO task_schedule_version(task_id,effective_from,recurrence,start_date,end_date) VALUES (?,?,'once',?,?)`,
        [id, date, date, date]);
      db.run(`INSERT INTO task_occurrence(id,task_id,due_date,title_snapshot,difficulty_snapshot,priority_snapshot,status,completed_at)
        VALUES (?,?,?,?,3,?,?,?)`, [`${id}:${date}`, id, date, title, priority, m.done ? "done" : "pending", m.done ? now : null]);
    }

    if (saved) {
      if (saved.context) setMeta(ctx, "app.context", saved.context);
      if (saved.moduleStats) setMeta(ctx, "app.moduleStats", JSON.stringify(saved.moduleStats));
      const seq = appendEvent(ctx, "legacy.imported", "legacy");
      for (const [currency, value] of [["xp", saved.xp], ["time_minutes", saved.credits]] as const) {
        const amount = Math.max(0, Math.trunc(Number(value) || 0));
        if (amount) db.run(`INSERT INTO ledger_entry(dedupe_key,event_seq,source_id,currency,amount,rule_version)
          VALUES (?,?,'legacy',?,?,0)`, [`legacy:${currency}`, seq, currency, amount]);
      }
    }
    setMeta(ctx, "app.initialised", now);
  });
}
