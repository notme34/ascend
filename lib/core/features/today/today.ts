import { Context, today } from '../../core/events';
import { balance } from '../rewards/rewards';
import { dayList } from '../routines/day';
import { taskCommands } from '../tasks/tasks';
import { organizerQueries } from '../organizer/organizer';
import { learningQueries } from '../learning/learning';
import { upcomingReminders } from '../reminders/schedule';

/** Everything the Today screen needs in one read, so screens never touch SQL. */
export function todayView(ctx: Context) {
  const date = today(ctx);
  const organizer = organizerQueries(ctx);
  return {
    date,
    lowDay: Boolean(ctx.db.first("SELECT 1 AS x FROM low_day_session WHERE local_date=? AND status='active'", [date])),
    routines: dayList(ctx, date),
    tasks: taskCommands(ctx).listForDay(date).filter((t) => t.status !== 'cancelled'),
    plan: ctx.db.all<{ id: string; title: string; startMinute: number | null; durationMinutes: number | null; status: string }>(
      `SELECT id,title_snapshot AS title,start_minute AS startMinute,duration_minutes AS durationMinutes,status
       FROM daily_plan_item WHERE local_date=? AND status<>'moved' ORDER BY start_minute,sort_order`, [date]),
    events: organizer.eventsBetween(date, date),
    birthdays: organizer.upcomingBirthdays(date, 7),
    maintenance: organizer.maintenanceDue(date),
    dueCards: learningQueries(ctx).dueCards(date).length,
    reminders: upcomingReminders(ctx, 1),
    xp: balance(ctx.db, 'xp'),
    timeCredits: Math.max(0, balance(ctx.db, 'time_minutes')),
  };
}
