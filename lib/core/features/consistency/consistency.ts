import { addDays, LocalDate } from '../../core/dates';
import { Context, today } from '../../core/events';
import { materialize } from '../routines/routines';

export interface DaySummary { date: LocalDate; done: number; excused: number; pending: number }

export function daySummaries(ctx: Context, from: LocalDate, to: LocalDate): DaySummary[] {
  const now = today(ctx);
  materialize(ctx, from, to < now ? to : now);
  return ctx.db.all<DaySummary>(
    `SELECT local_date AS date,
       SUM(status = 'done') AS done,
       SUM(status = 'excused') AS excused,
       SUM(status = 'pending') AS pending
     FROM occurrence WHERE local_date BETWEEN ? AND ?
     GROUP BY local_date ORDER BY local_date`, [from, to]);
}

/** done / (expected - excused). Today's unfinished items are not yet misses. null = nothing to measure. */
export function consistency(ctx: Context, windowDays = 28): number | null {
  const now = today(ctx);
  let done = 0, due = 0;
  for (const d of daySummaries(ctx, addDays(now, -(windowDays - 1)), now)) {
    done += d.done;
    due += d.done + (d.date < now ? d.pending : 0);
  }
  return due === 0 ? null : done / due;
}

/** Days in a row with everything done. Excused and unscheduled days neither break nor extend it. */
export function streak(ctx: Context): number {
  const now = today(ctx);
  const start = ctx.db.first<{ d: string | null }>('SELECT MIN(effective_from) AS d FROM schedule_version')!.d;
  if (!start) return 0;
  let count = 0;
  for (const day of daySummaries(ctx, start, now).reverse()) {
    if (day.pending > 0 && day.date === now) continue;
    if (day.pending > 0) break;
    if (day.done > 0) count++;
  }
  return count;
}
