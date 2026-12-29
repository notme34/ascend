import { addDays, LocalDate, weekday } from '../../core/dates';
import { Context, today } from '../../core/events';

export interface DueReminder {
  /** Stable per rule and day, so scheduling twice replaces instead of duplicating. */
  key: string;
  ruleId: string;
  title: string;
  /** Wall-clock date and time in the user's zone. The host turns this into an instant. */
  date: LocalDate;
  time: string;
}

interface Rule {
  id: string; title: string; entity_type: string; entity_id: string | null;
  local_time: string; weekdays_mask: number; quiet_hours_start: string | null; quiet_hours_end: string | null;
}

function wallClock(ctx: Context): { date: LocalDate; time: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ctx.clock.timeZone(), hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(ctx.clock.now());
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** True when the item no longer needs a nudge on that ASCEND day. */
function settled(ctx: Context, rule: Rule, date: LocalDate): boolean {
  if (!rule.entity_id) return false;
  const { db } = ctx;
  if (rule.entity_type === 'task' || rule.entity_type === 'routine') {
    const [parent, rows, key, day] = rule.entity_type === 'task'
      ? ['task', 'task_occurrence', 'task_id', 'due_date']
      : ['routine', 'occurrence', 'routine_id', 'local_date'];
    if (db.first(`SELECT 1 AS x FROM ${parent} WHERE id=? AND archived_on IS NOT NULL`, [rule.entity_id])) return true;
    const row = db.first<{ status: string }>(`SELECT status FROM ${rows} WHERE ${key}=? AND ${day}=?`, [rule.entity_id, date]);
    return row !== null && row.status !== 'pending';
  }
  if (rule.entity_type === 'workout') {
    const row = db.first<{ status: string }>('SELECT status FROM workout_session WHERE id=?', [rule.entity_id]);
    return row !== null && row.status !== 'planned';
  }
  return false;
}

/**
 * Notifications that should exist from now for the next `days` days. Call again after any change
 * and replace everything previously scheduled with the result. A reminder inside quiet hours
 * moves to the moment they end.
 */
export function upcomingReminders(ctx: Context, days = 7): DueReminder[] {
  const now = wallClock(ctx);
  const rules = ctx.db.all<Rule>('SELECT * FROM reminder_rule WHERE enabled=1');
  const out: DueReminder[] = [];
  const start = today(ctx);
  for (let offset = 0; offset < Math.max(1, Math.min(31, Math.trunc(days))); offset++) {
    const day = addDays(start, offset);
    for (const rule of rules) {
      if (!(rule.weekdays_mask & (1 << weekday(day))) || settled(ctx, rule, day)) continue;
      // Times before the day boundary belong to this ASCEND day but fall on the next calendar date.
      let date = Number(rule.local_time.slice(0, 2)) < ctx.dayStartHour ? addDays(day, 1) : day;
      let time = rule.local_time;
      const from = rule.quiet_hours_start, to = rule.quiet_hours_end;
      if (from && to && from !== to) {
        const quiet = from < to ? time >= from && time < to : time >= from || time < to;
        if (quiet) {
          if (from > to && time >= from) date = addDays(date, 1);
          time = to;
        }
      }
      if (date < now.date || (date === now.date && time <= now.time)) continue;
      out.push({ key: `${rule.id}:${day}`, ruleId: rule.id, title: rule.title, date, time });
    }
  }
  return out.sort((a, b) => `${a.date}${a.time}${a.key}`.localeCompare(`${b.date}${b.time}${b.key}`));
}
