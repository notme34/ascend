import { addDays, LocalDate, weekday, isLocalDate } from '../../core/dates';
import { appendEvent, CommandResult, Context, runCommand, today } from '../../core/events';
import { award, DEFAULT_RULES, Difficulty, reverse, RewardRules } from '../rewards/rewards';

export type Recurrence =
  | { kind: 'once'; startDate: LocalDate }
  | { kind: 'daily'; startDate: LocalDate; endDate?: LocalDate }
  | { kind: 'weekly'; startDate: LocalDate; weekdays: number[]; endDate?: LocalDate }
  | { kind: 'interval'; startDate: LocalDate; everyDays: number; endDate?: LocalDate };

export interface NewTask {
  title: string;
  description?: string;
  category?: string;
  priority?: 1 | 2 | 3 | 4;
  difficulty: Difficulty;
  estimatedMinutes?: number;
  essential?: boolean;
  rewardEligible?: boolean;
  recurrence: Recurrence;
}

export interface TaskDayItem {
  id: string;
  taskId: string;
  dueDate: LocalDate;
  title: string;
  category: string;
  priority: number;
  difficulty: Difficulty;
  estimatedMinutes: number | null;
  essential: number;
  status: 'pending' | 'done' | 'excused' | 'cancelled';
}

interface ScheduleRow {
  task_id: string;
  effective_from: LocalDate;
  effective_until: LocalDate | null;
  recurrence: Recurrence['kind'];
  start_date: LocalDate;
  end_date: LocalDate | null;
  weekdays_mask: number;
  interval_days: number | null;
  title: string;
  difficulty: Difficulty;
  priority: number;
  archived_on: LocalDate | null;
}

const invalid: CommandResult = { ok: false, error: 'invalid' };
const notFound: CommandResult = { ok: false, error: 'not_found' };
const DAY_MS = 86_400_000;

function validRecurrence(value: Recurrence): { mask: number; interval: number | null } | null {
  const endDate = 'endDate' in value ? value.endDate : undefined;
  if (!isLocalDate(value.startDate) || (endDate !== undefined &&
      (!isLocalDate(endDate) || endDate < value.startDate))) return null;
  if (value.kind === 'once' || value.kind === 'daily') return { mask: 0, interval: null };
  if (value.kind === 'weekly') {
    if (!value.weekdays.length || value.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return null;
    return { mask: value.weekdays.reduce((m, d) => m | (1 << d), 0), interval: null };
  }
  if (!Number.isInteger(value.everyDays) || value.everyDays < 1 || value.everyDays > 365) return null;
  return { mask: 0, interval: value.everyDays };
}

function dateDistance(a: LocalDate, b: LocalDate): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

function isScheduled(row: ScheduleRow, date: LocalDate): boolean {
  if (date < row.effective_from || (row.effective_until && date > row.effective_until) ||
      date < row.start_date || (row.end_date && date > row.end_date) || row.archived_on && date >= row.archived_on) return false;
  if (row.recurrence === 'once') return date === row.start_date;
  if (row.recurrence === 'daily') return true;
  if (row.recurrence === 'weekly') return (row.weekdays_mask & (1 << weekday(date))) !== 0;
  return row.interval_days !== null && dateDistance(row.start_date, date) % row.interval_days === 0;
}

/** Creates expected task occurrences only through the requested date range. Safe to call repeatedly. */
export function materializeTasks(ctx: Context, from: LocalDate, to: LocalDate): void {
  if (!isLocalDate(from) || !isLocalDate(to) || to < from) return;
  const rows = ctx.db.all<ScheduleRow>(
    `SELECT s.task_id, s.effective_from, s.effective_until, s.recurrence, s.start_date,
            s.end_date, s.weekdays_mask, s.interval_days, t.title, t.difficulty, t.priority, t.archived_on
     FROM task_schedule_version s JOIN task t ON t.id = s.task_id
     ORDER BY s.task_id, s.effective_from`,
  );
  ctx.db.transaction(() => {
    for (const row of rows) {
      const first = row.start_date > from ? row.start_date : from;
      for (let date = first; date <= to; date = addDays(date, 1)) {
        if (isScheduled(row, date)) {
          ctx.db.run(
            // A row cancelled by an earlier reschedule comes back if the current schedule expects it.
            `INSERT INTO task_occurrence
             (id, task_id, due_date, title_snapshot, difficulty_snapshot, priority_snapshot)
             VALUES (?,?,?,?,?,?)
             ON CONFLICT(task_id, due_date) DO UPDATE SET status='pending',
              title_snapshot=excluded.title_snapshot, difficulty_snapshot=excluded.difficulty_snapshot,
              priority_snapshot=excluded.priority_snapshot
             WHERE task_occurrence.status='cancelled'`,
            [`${row.task_id}:${date}`, row.task_id, date, row.title, row.difficulty, row.priority],
          );
        }
      }
    }
  });
}

function latestPrerequisiteStatus(ctx: Context, prerequisiteId: string, dueDate: LocalDate): string | null {
  return ctx.db.first<{ status: string }>(
    `SELECT status FROM task_occurrence WHERE task_id = ? AND due_date <= ? AND status <> 'cancelled'
     ORDER BY due_date DESC LIMIT 1`, [prerequisiteId, dueDate],
  )?.status ?? null;
}

export function taskCommands(ctx: Context, rules: RewardRules = DEFAULT_RULES) {
  const { db } = ctx;
  return {
    create: (input: NewTask): Promise<CommandResult> => runCommand(db, () => {
      const title = input.title.trim();
      const category = (input.category ?? 'personal').trim();
      const recurrence = validRecurrence(input.recurrence);
      const priority = input.priority ?? 2;
      const estimate = input.estimatedMinutes ?? null;
      if (!title || title.length > 160 || !category || category.length > 60 || !recurrence ||
          ![1, 2, 3].includes(input.difficulty) || ![1, 2, 3, 4].includes(priority) ||
          (estimate !== null && (!Number.isInteger(estimate) || estimate < 1 || estimate > 1440))) return invalid;
      const id = ctx.newId();
      const r = input.recurrence;
      db.run(
        `INSERT INTO task(id,title,description,category,priority,difficulty,estimated_minutes,essential,reward_eligible,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, title, input.description?.trim() ?? '', category, priority, input.difficulty, estimate,
          Number(input.essential ?? false), Number(input.rewardEligible ?? true), ctx.clock.now().toISOString()],
      );
      db.run(
        `INSERT INTO task_schedule_version(task_id,effective_from,effective_until,recurrence,start_date,end_date,weekdays_mask,interval_days)
         VALUES (?,?,NULL,?,?,?,?,?)`,
        [id, r.startDate, r.kind, r.startDate, r.kind === 'once' ? r.startDate : r.endDate ?? null, recurrence.mask, recurrence.interval],
      );
      appendEvent(ctx, 'task.created', id, { recurrence: r.kind });
      return { ok: true, changed: true, id };
    }),

    update: (taskId: string, patch: Partial<Pick<NewTask, 'title' | 'description' | 'category' | 'priority' | 'difficulty' | 'estimatedMinutes' | 'essential' | 'rewardEligible'>>): Promise<CommandResult> => runCommand(db, () => {
      const current = db.first<{ id: string }>('SELECT id FROM task WHERE id=? AND archived_on IS NULL', [taskId]);
      if (!current) return notFound;
      if (Object.keys(patch).length === 0) return { ok: true, changed: false };
      const title = patch.title?.trim();
      const category = patch.category?.trim();
      const estimate = patch.estimatedMinutes;
      if ((patch.title !== undefined && (!title || title.length > 160)) ||
          (patch.category !== undefined && (!category || category.length > 60)) ||
          (patch.priority !== undefined && ![1,2,3,4].includes(patch.priority)) ||
          (patch.difficulty !== undefined && ![1,2,3].includes(patch.difficulty)) ||
          (estimate !== undefined && estimate !== null && (!Number.isInteger(estimate) || estimate < 1 || estimate > 1440))) return invalid;
      const fields: string[] = [];
      const values: (string | number | null)[] = [];
      const add = (column: string, value: string | number | null) => { fields.push(`${column}=?`); values.push(value); };
      if (title !== undefined) add('title', title);
      if (patch.description !== undefined) add('description', patch.description.trim());
      if (category !== undefined) add('category', category);
      if (patch.priority !== undefined) add('priority', patch.priority);
      if (patch.difficulty !== undefined) add('difficulty', patch.difficulty);
      if (estimate !== undefined) add('estimated_minutes', estimate);
      if (patch.essential !== undefined) add('essential', Number(patch.essential));
      if (patch.rewardEligible !== undefined) add('reward_eligible', Number(patch.rewardEligible));
      db.run(`UPDATE task SET ${fields.join(',')} WHERE id=?`, [...values, taskId]);
      // Only not-yet-completed occurrences are refreshed. Historical snapshots stay intact.
      const pending = db.all<{ id: string }>(`SELECT id FROM task_occurrence WHERE task_id=? AND due_date>=? AND status='pending'`, [taskId, today(ctx)]);
      for (const item of pending) {
        db.run(`UPDATE task_occurrence SET title_snapshot=COALESCE(?,title_snapshot),
          difficulty_snapshot=COALESCE(?,difficulty_snapshot),priority_snapshot=COALESCE(?,priority_snapshot) WHERE id=?`,
          [title ?? null, patch.difficulty ?? null, patch.priority ?? null, item.id]);
      }
      appendEvent(ctx, 'task.updated', taskId, { fields: Object.keys(patch) });
      return { ok: true, changed: true };
    }),

    reschedule: (taskId: string, recurrenceInput: Recurrence): Promise<CommandResult> => runCommand(db, () => {
      const task = db.first<{ id: string }>('SELECT id FROM task WHERE id=? AND archived_on IS NULL', [taskId]);
      if (!task) return notFound;
      const date = today(ctx);
      const recurrence: Recurrence = { ...recurrenceInput, startDate: date } as Recurrence;
      const parsed = validRecurrence(recurrence);
      if (!parsed) return invalid;
      const yesterday = addDays(date, -1);
      const activeVersion = db.first<{ effective_from: LocalDate }>(
        `SELECT effective_from FROM task_schedule_version
         WHERE task_id=? AND effective_from<? AND (effective_until IS NULL OR effective_until>=?)
         ORDER BY effective_from DESC LIMIT 1`, [taskId, date, date],
      );
      if (activeVersion) {
        db.run(`UPDATE task_schedule_version SET effective_until=? WHERE task_id=? AND effective_from=?`,
          [yesterday, taskId, activeVersion.effective_from]);
      }
      db.run(`DELETE FROM task_schedule_version WHERE task_id=? AND effective_from>=?`, [taskId, date]);
      const endDate = recurrence.kind === 'once' ? date : recurrence.endDate ?? null;
      db.run(
        `INSERT INTO task_schedule_version(task_id,effective_from,effective_until,recurrence,start_date,end_date,weekdays_mask,interval_days)
         VALUES (?,?,NULL,?,?,?,?,?)`,
        [taskId, date, recurrence.kind, date, endDate, parsed.mask, parsed.interval],
      );
      const pending = db.all<{ id: string }>(`SELECT id FROM task_occurrence WHERE task_id=? AND due_date>=? AND status='pending'`, [taskId, date]);
      for (const row of pending) {
        db.run(`UPDATE task_occurrence SET status='cancelled' WHERE id=?`, [row.id]);
        appendEvent(ctx, 'task.occurrence_cancelled', row.id, { reason: 'rescheduled' });
      }
      appendEvent(ctx, 'task.rescheduled', taskId, { recurrence: recurrence.kind, effectiveFrom: date });
      return { ok: true, changed: true };
    }),

    archive: (taskId: string): Promise<CommandResult> => runCommand(db, () => {
      const task = db.first<{ archived_on: LocalDate | null }>('SELECT archived_on FROM task WHERE id=?', [taskId]);
      if (!task) return notFound;
      if (task.archived_on) return { ok: true, changed: false };
      const date = today(ctx);
      db.run('UPDATE task SET archived_on=? WHERE id=?', [date, taskId]);
      const pending = db.all<{ id: string }>(`SELECT id FROM task_occurrence WHERE task_id=? AND due_date>=? AND status='pending'`, [taskId, date]);
      for (const row of pending) {
        db.run(`UPDATE task_occurrence SET status='cancelled' WHERE id=?`, [row.id]);
        appendEvent(ctx, 'task.occurrence_cancelled', row.id, { reason: 'archived' });
      }
      appendEvent(ctx, 'task.archived', taskId, { effectiveDate: date });
      return { ok: true, changed: true };
    }),

    addSubtask: (taskId: string, title: string): Promise<CommandResult> => runCommand(db, () => {
      const task = db.first('SELECT 1 AS x FROM task WHERE id=? AND archived_on IS NULL', [taskId]);
      const clean = title.trim();
      if (!task) return notFound;
      if (!clean || clean.length > 160) return invalid;
      const id = ctx.newId();
      const order = db.first<{ n: number }>('SELECT COUNT(*) AS n FROM task_subtask WHERE task_id=?', [taskId])!.n;
      db.run('INSERT INTO task_subtask(id,task_id,title,sort_order,created_at) VALUES (?,?,?,?,?)',
        [id, taskId, clean, order, ctx.clock.now().toISOString()]);
      appendEvent(ctx, 'task.subtask_added', taskId, { subtaskId: id });
      return { ok: true, changed: true, id };
    }),

    setSubtaskDone: (subtaskId: string, done: boolean): Promise<CommandResult> => runCommand(db, () => {
      const subtask = db.first<{ id: string; task_id: string; status: string }>(
        'SELECT id,task_id,status FROM task_subtask WHERE id=?', [subtaskId],
      );
      if (!subtask) return notFound;
      if ((subtask.status === 'done') === done) return { ok: true, changed: false };
      db.run('UPDATE task_subtask SET status=?,completed_at=? WHERE id=?',
        [done ? 'done' : 'pending', done ? ctx.clock.now().toISOString() : null, subtaskId]);
      appendEvent(ctx, done ? 'task.subtask_completed' : 'task.subtask_reopened', subtask.task_id, { subtaskId });
      return { ok: true, changed: true };
    }),

    addDependency: (taskId: string, prerequisiteTaskId: string): Promise<CommandResult> => runCommand(db, () => {
      if (taskId === prerequisiteTaskId) return invalid;
      const exists = db.first<{ n: number }>(
        'SELECT COUNT(*) AS n FROM task WHERE id IN (?,?) AND archived_on IS NULL', [taskId, prerequisiteTaskId],
      )?.n ?? 0;
      if (exists !== 2) return notFound;
      const edges = db.all<{ task_id: string; depends_on_task_id: string }>('SELECT task_id, depends_on_task_id FROM task_dependency');
      const graph = new Map<string, string[]>();
      for (const edge of edges) graph.set(edge.task_id, [...(graph.get(edge.task_id) ?? []), edge.depends_on_task_id]);
      const stack = [prerequisiteTaskId];
      const seen = new Set<string>();
      while (stack.length) {
        const current = stack.pop()!;
        if (current === taskId) return invalid;
        if (seen.has(current)) continue;
        seen.add(current);
        stack.push(...(graph.get(current) ?? []));
      }
      if (edges.some((e) => e.task_id === taskId && e.depends_on_task_id === prerequisiteTaskId)) {
        return { ok: true, changed: false };
      }
      db.run('INSERT INTO task_dependency(task_id,depends_on_task_id) VALUES (?,?)', [taskId, prerequisiteTaskId]);
      appendEvent(ctx, 'task.dependency_added', taskId, { prerequisiteTaskId });
      return { ok: true, changed: true };
    }),

    listForDay: (date: LocalDate = today(ctx)): TaskDayItem[] => {
      if (!isLocalDate(date) || date > today(ctx)) return [];
      materializeTasks(ctx, date, date);
      return db.all<TaskDayItem>(
        `SELECT o.id, t.id AS taskId, o.due_date AS dueDate, o.title_snapshot AS title,
                t.category, o.priority_snapshot AS priority, o.difficulty_snapshot AS difficulty,
                t.estimated_minutes AS estimatedMinutes, t.essential, o.status
         FROM task_occurrence o JOIN task t ON t.id = o.task_id
         WHERE o.due_date = ? AND t.archived_on IS NULL
         ORDER BY t.essential DESC, o.priority_snapshot DESC, o.due_date, o.id`, [date],
      );
    },

    removeDependency: (taskId: string, prerequisiteTaskId: string): Promise<CommandResult> => runCommand(db, () => {
      const removed = db.run('DELETE FROM task_dependency WHERE task_id=? AND depends_on_task_id=?', [taskId, prerequisiteTaskId]).changes;
      if (!removed) return { ok: true, changed: false };
      appendEvent(ctx, 'task.dependency_removed', taskId, { prerequisiteTaskId });
      return { ok: true, changed: true };
    }),

    complete: async (occurrenceId: string): Promise<CommandResult> => {
      // Prerequisites must have their expected rows before we judge them. This runs before the
      // command's own transaction because transactions cannot be nested.
      try {
        const due = db.first<{ due_date: LocalDate }>('SELECT due_date FROM task_occurrence WHERE id=?', [occurrenceId])?.due_date;
        if (due && due <= today(ctx)) materializeTasks(ctx, due, due);
      } catch {
        return { ok: false, error: 'storage' };
      }
      return runCommand(db, () => {
      const occurrence = db.first<{ id: string; task_id: string; due_date: LocalDate; status: string; difficulty_snapshot: Difficulty }>(
        'SELECT id,task_id,due_date,status,difficulty_snapshot FROM task_occurrence WHERE id = ?', [occurrenceId],
      );
      if (!occurrence) return notFound;
      if (occurrence.status === 'done') return { ok: true, changed: false };
      // A one-off stays open until done; only recurring days expire.
      const oneOff = Boolean(db.first(
        "SELECT 1 AS x FROM task_schedule_version WHERE task_id=? AND recurrence='once' AND start_date=?",
        [occurrence.task_id, occurrence.due_date]));
      if (occurrence.status !== 'pending' || occurrence.due_date > today(ctx) ||
          (!oneOff && occurrence.due_date < addDays(today(ctx), -rules.completionWindowDays))) return invalid;
      const dependencies = db.all<{ depends_on_task_id: string }>(
        `SELECT d.depends_on_task_id FROM task_dependency d JOIN task p ON p.id = d.depends_on_task_id
         WHERE d.task_id = ? AND p.archived_on IS NULL`, [occurrence.task_id],
      );
      if (dependencies.some((d) => latestPrerequisiteStatus(ctx, d.depends_on_task_id, occurrence.due_date) !== 'done')) {
        return { ok: false, error: 'blocked' };
      }
      db.run(`UPDATE task_occurrence SET status = 'done', completed_at = ? WHERE id = ?`,
        [ctx.clock.now().toISOString(), occurrenceId]);
      const seq = appendEvent(ctx, 'task.completed', occurrenceId, { taskId: occurrence.task_id });
      const task = db.first<{ reward_eligible: number }>('SELECT reward_eligible FROM task WHERE id = ?', [occurrence.task_id]);
      if (task?.reward_eligible) {
        const cycle = db.first<{ n: number }>(
          `SELECT COUNT(*) AS n FROM domain_event WHERE aggregate_id = ? AND type = 'task.completed'`, [occurrenceId],
        )!.n - 1;
        award(db, rules, seq, occurrenceId, cycle, occurrence.difficulty_snapshot);
      }
      return { ok: true, changed: true };
      });
    },

    undo: (occurrenceId: string): Promise<CommandResult> => runCommand(db, () => {
      const occurrence = db.first<{ status: string }>('SELECT status FROM task_occurrence WHERE id = ?', [occurrenceId]);
      if (!occurrence) return notFound;
      if (occurrence.status !== 'done') return { ok: true, changed: false };
      const cycle = db.first<{ n: number }>(
        `SELECT COUNT(*) AS n FROM domain_event WHERE aggregate_id = ? AND type = 'task.completed'`, [occurrenceId],
      )!.n - 1;
      db.run(`UPDATE task_occurrence SET status = 'pending', completed_at = NULL WHERE id = ?`, [occurrenceId]);
      reverse(db, appendEvent(ctx, 'task.undone', occurrenceId), occurrenceId, cycle);
      return { ok: true, changed: true };
    }),

    excuse: (occurrenceId: string, reason: string): Promise<CommandResult> => runCommand(db, () => {
      const occurrence = db.first<{ status: string }>('SELECT status FROM task_occurrence WHERE id = ?', [occurrenceId]);
      if (!occurrence) return notFound;
      if (occurrence.status === 'excused') return { ok: true, changed: false };
      if (occurrence.status !== 'pending' || !reason.trim()) return invalid;
      db.run(`UPDATE task_occurrence SET status = 'excused', excuse_reason = ? WHERE id = ?`, [reason.trim(), occurrenceId]);
      appendEvent(ctx, 'task.excused', occurrenceId, { reason: reason.trim() });
      return { ok: true, changed: true };
    }),

    restore: (occurrenceId: string): Promise<CommandResult> => runCommand(db, () => {
      const occurrence = db.first<{ status: string }>('SELECT status FROM task_occurrence WHERE id = ?', [occurrenceId]);
      if (!occurrence) return notFound;
      if (occurrence.status !== 'excused') return { ok: true, changed: false };
      db.run(`UPDATE task_occurrence SET status='pending',excuse_reason=NULL WHERE id=?`, [occurrenceId]);
      appendEvent(ctx, 'task.restored', occurrenceId, { reason: 'user_restore' });
      return { ok: true, changed: true };
    }),
  };
}
