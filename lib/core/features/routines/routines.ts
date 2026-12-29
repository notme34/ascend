import { addDays, LocalDate, weekday } from '../../core/dates';
import { appendEvent, CommandResult, Context, runCommand, today } from '../../core/events';
import { award, DEFAULT_RULES, Difficulty, reverse, RewardRules } from '../rewards/rewards';

export type { CommandResult };

export interface NewRoutine {
  title: string;
  difficulty: Difficulty;
  /** 0 = Monday ... 6 = Sunday */
  weekdays: number[];
}

type Occurrence = { id: string; status: string; local_date: string; difficulty: Difficulty };

const invalid: CommandResult = { ok: false, error: 'invalid' };
const notFound: CommandResult = { ok: false, error: 'not_found' };

export function toMask(days: number[]): number | null {
  if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return null;
  return days.reduce((mask, d) => mask | (1 << d), 0);
}

/** Creates the expected occurrences for a date range. Safe to call repeatedly. */
export function materialize(ctx: Context, from: LocalDate, to: LocalDate): void {
  const { db } = ctx;
  db.transaction(() => {
    const versions = db.all<{ routine_id: string; effective_from: string; weekdays: number; archived_on: string | null }>(
      `SELECT s.routine_id, s.effective_from, s.weekdays, r.archived_on
       FROM schedule_version s JOIN routine r ON r.id = s.routine_id
       ORDER BY s.routine_id, s.effective_from`,
    );
    versions.forEach((v, i) => {
      const next = versions[i + 1];
      const until = next?.routine_id === v.routine_id ? next.effective_from : null;
      for (let d = v.effective_from > from ? v.effective_from : from; d <= to; d = addDays(d, 1)) {
        if ((until && d >= until) || (v.archived_on && d >= v.archived_on)) break;
        if (v.weekdays & (1 << weekday(d))) {
          db.run('INSERT OR IGNORE INTO occurrence(id, routine_id, local_date) VALUES (?,?,?)',
            [`${v.routine_id}:${d}`, v.routine_id, d]);
        }
      }
    });
  });
}

export function routineCommands(ctx: Context, rules: RewardRules = DEFAULT_RULES) {
  const { db } = ctx;

  const guard = (work: () => CommandResult) => runCommand(db, work);

  const find = (id: string) => db.first<Occurrence>(
    `SELECT o.id, o.status, o.local_date, r.difficulty
     FROM occurrence o JOIN routine r ON r.id = o.routine_id WHERE o.id = ?`, [id]);

  const inWindow = (date: LocalDate) =>
    date <= today(ctx) && date >= addDays(today(ctx), -rules.completionWindowDays);

  const completions = (id: string) => db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM domain_event WHERE aggregate_id = ? AND type = 'routine.completed'`, [id])!.n;

  const dropUntouched = (routineId: string, from: LocalDate) => db.run(
    `DELETE FROM occurrence WHERE routine_id = ? AND local_date >= ? AND status = 'pending'`, [routineId, from]);

  return {
    create: (input: NewRoutine) => guard(() => {
      const mask = toMask(input.weekdays);
      const title = input.title.trim();
      if (!title || title.length > 120 || mask === null || ![1, 2, 3].includes(input.difficulty)) return invalid;
      const id = ctx.newId();
      db.run('INSERT INTO routine(id, title, difficulty) VALUES (?,?,?)', [id, title, input.difficulty]);
      db.run('INSERT INTO schedule_version VALUES (?,?,?)', [id, today(ctx), mask]);
      appendEvent(ctx, 'routine.created', id);
      return { ok: true, changed: true, id };
    }),

    /** Applies from today. Earlier expectations are never rewritten. */
    reschedule: (routineId: string, weekdays: number[]) => guard(() => {
      const mask = toMask(weekdays);
      if (mask === null) return invalid;
      if (!db.first('SELECT 1 AS x FROM routine WHERE id = ? AND archived_on IS NULL', [routineId])) return notFound;
      db.run('INSERT OR REPLACE INTO schedule_version VALUES (?,?,?)', [routineId, today(ctx), mask]);
      dropUntouched(routineId, today(ctx));
      appendEvent(ctx, 'routine.rescheduled', routineId, { mask });
      return { ok: true, changed: true };
    }),

    archive: (routineId: string) => guard(() => {
      const row = db.first<{ archived_on: string | null }>('SELECT archived_on FROM routine WHERE id = ?', [routineId]);
      if (!row) return notFound;
      if (row.archived_on) return { ok: true, changed: false };
      db.run('UPDATE routine SET archived_on = ? WHERE id = ?', [today(ctx), routineId]);
      dropUntouched(routineId, today(ctx));
      appendEvent(ctx, 'routine.archived', routineId);
      return { ok: true, changed: true };
    }),

    complete: (occurrenceId: string) => guard(() => {
      const o = find(occurrenceId);
      if (!o) return notFound;
      if (o.status === 'done') return { ok: true, changed: false };
      if (o.status !== 'pending' || !inWindow(o.local_date)) return invalid;
      const cycle = completions(o.id);
      db.run(`UPDATE occurrence SET status = 'done' WHERE id = ?`, [o.id]);
      const seq = appendEvent(ctx, 'routine.completed', o.id);
      award(db, rules, seq, o.id, cycle, o.difficulty);
      return { ok: true, changed: true };
    }),

    undo: (occurrenceId: string) => guard(() => {
      const o = find(occurrenceId);
      if (!o) return notFound;
      if (o.status !== 'done') return { ok: true, changed: false };
      const cycle = completions(o.id) - 1;
      db.run(`UPDATE occurrence SET status = 'pending' WHERE id = ?`, [o.id]);
      reverse(db, appendEvent(ctx, 'routine.undone', o.id), o.id, cycle);
      return { ok: true, changed: true };
    }),

    /** A legitimate reason to skip. No reward and no penalty. */
    excuse: (occurrenceId: string, reason: string) => guard(() => {
      const o = find(occurrenceId);
      if (!o) return notFound;
      if (o.status === 'excused') return { ok: true, changed: false };
      if (o.status === 'done' || !reason.trim()) return invalid;
      db.run(`UPDATE occurrence SET status = 'excused' WHERE id = ?`, [o.id]);
      appendEvent(ctx, 'routine.excused', o.id, { reason: reason.trim() });
      return { ok: true, changed: true };
    }),

    /** Restores a previously excused occurrence without issuing a reward. */
    restore: (occurrenceId: string) => guard(() => {
      const o = find(occurrenceId);
      if (!o) return notFound;
      if (o.status !== 'excused') return { ok: true, changed: false };
      db.run(`UPDATE occurrence SET status = 'pending' WHERE id = ?`, [o.id]);
      appendEvent(ctx, 'routine.restored', o.id, { reason: 'user_restore' });
      return { ok: true, changed: true };
    }),
  };
}
