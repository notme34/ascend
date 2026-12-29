import { LocalDate } from '../../core/dates';
import { Context, today } from '../../core/events';
import { consistency, daySummaries, streak } from '../consistency/consistency';
import { balance } from '../rewards/rewards';
import { materializeTasks } from '../tasks/tasks';

export interface DailyOverview {
  date: LocalDate;
  routines: { done: number; pending: number; excused: number };
  tasks: { done: number; pending: number; excused: number };
  xp: number;
  timeCredits: number;
  routineConsistency28d: number | null;
  routineStreak: number;
}

/** Read model only: analytics never awards rewards or mutates task completion state. */
export function analyticsQueries(ctx: Context) {
  return {
    dailyOverview: (date: LocalDate = today(ctx)): DailyOverview => {
      const routine = daySummaries(ctx, date, date)[0] ?? { date, done: 0, pending: 0, excused: 0 };
      if (date <= today(ctx)) materializeTasks(ctx, date, date);
      const task = ctx.db.first<{ done: number; pending: number; excused: number }>(
        `SELECT SUM(status='done') AS done,SUM(status='pending') AS pending,SUM(status='excused') AS excused
         FROM task_occurrence WHERE due_date=?`, [date],
      ) ?? { done: 0, pending: 0, excused: 0 };
      return {
        date,
        routines: { done: routine.done, pending: routine.pending, excused: routine.excused },
        tasks: { done: task.done ?? 0, pending: task.pending ?? 0, excused: task.excused ?? 0 },
        xp: balance(ctx.db, 'xp'),
        timeCredits: balance(ctx.db, 'time_minutes'),
        routineConsistency28d: consistency(ctx, 28),
        routineStreak: streak(ctx),
      };
    },

    taskHistory: (from: LocalDate, to: LocalDate) => {
      materializeTasks(ctx, from, to < today(ctx) ? to : today(ctx));
      return ctx.db.all(
        `SELECT due_date AS date,
          SUM(status='done') AS done,SUM(status='pending') AS pending,
          SUM(status='excused') AS excused,SUM(status='cancelled') AS cancelled
         FROM task_occurrence WHERE due_date BETWEEN ? AND ? GROUP BY due_date ORDER BY due_date`, [from, to],
      );
    },

    eventHistory: (limit = 100) => ctx.db.all(
      `SELECT seq,type,aggregate_id AS aggregateId,payload,occurred_at AS occurredAt,
              time_zone AS timeZone,local_date AS localDate
       FROM domain_event ORDER BY seq DESC LIMIT ?`, [Math.max(1, Math.min(500, Math.trunc(limit)))],
    ),
  };
}
