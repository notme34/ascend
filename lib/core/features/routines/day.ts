import { LocalDate } from '../../core/dates';
import { appendEvent, CommandResult, Context, runCommand, today } from '../../core/events';
import { materialize } from './routines';

export interface DayItem {
  id: string; routineId: string; title: string; difficulty: 1 | 2 | 3;
  essential: number; status: 'pending' | 'done' | 'excused';
}

export const MAX_ESSENTIALS = 3;

/** What the Today screen shows. Future dates are not created. */
export function dayList(ctx: Context, date: LocalDate = today(ctx)): DayItem[] {
  if (date <= today(ctx)) materialize(ctx, date, date);
  return ctx.db.all<DayItem>(
    `SELECT o.id, r.id AS routineId, r.title, r.difficulty, r.essential, o.status
     FROM occurrence o JOIN routine r ON r.id = o.routine_id
     WHERE o.local_date = ? ORDER BY r.essential DESC, r.title, r.id`, [date]);
}

/** @deprecated Screens should use lowDayFlow (preview, then apply). Kept for existing callers. */
export function lowDayCommands(ctx: Context) {
  const { db } = ctx;
  return {
    setEssential: (routineId: string, essential: boolean) => runCommand(db, () => {
      const row = db.first<{ essential: number }>('SELECT essential FROM routine WHERE id = ? AND archived_on IS NULL', [routineId]);
      if (!row) return { ok: false, error: 'not_found' };
      if (row.essential === Number(essential)) return { ok: true, changed: false };
      const count = db.first<{ n: number }>('SELECT COUNT(*) AS n FROM routine WHERE essential = 1 AND archived_on IS NULL')!.n;
      if (essential && count >= MAX_ESSENTIALS) return { ok: false, error: 'invalid' };
      db.run('UPDATE routine SET essential = ? WHERE id = ?', [Number(essential), routineId]);
      return { ok: true, changed: true };
    }),

    /** Excuses today's unfinished non-essentials. */
    start: async (): Promise<CommandResult> => {
      materialize(ctx, today(ctx), today(ctx));
      return runCommand(db, () => {
        const open = db.all<{ id: string }>(
          `SELECT o.id FROM occurrence o JOIN routine r ON r.id = o.routine_id
           WHERE o.local_date = ? AND o.status = 'pending' AND r.essential = 0`, [today(ctx)]);
        for (const { id } of open) {
          db.run(`UPDATE occurrence SET status = 'excused' WHERE id = ?`, [id]);
          appendEvent(ctx, 'routine.excused', id, { reason: 'low day', lowDay: true });
        }
        return { ok: true, changed: open.length > 0 };
      });
    },

    /** Restores only what low day mode excused. */
    end: () => runCommand(db, () => {
      const excused = db.all<{ id: string; payload: string }>(
        `SELECT o.id, e.payload FROM occurrence o JOIN domain_event e ON e.aggregate_id = o.id
         WHERE o.local_date = ? AND o.status = 'excused'
           AND e.seq = (SELECT MAX(seq) FROM domain_event WHERE aggregate_id = o.id)`, [today(ctx)],
      ).filter((row) => JSON.parse(row.payload).lowDay === true);
      for (const { id } of excused) {
        db.run(`UPDATE occurrence SET status = 'pending' WHERE id = ?`, [id]);
        appendEvent(ctx, 'routine.restored', id);
      }
      return { ok: true, changed: excused.length > 0 };
    }),
  };
}
