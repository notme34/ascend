import { isLocalDate, LocalDate } from '../../core/dates';
import { appendEvent, Context, runCommand, CommandResult, today } from '../../core/events';

const invalid: CommandResult = { ok: false, error: 'invalid' };

/** Optional self-reported wellbeing context. It is not a diagnosis or medical assessment. */
export function recoveryCommands(ctx: Context) {
  const { db } = ctx;
  return {
    saveCheckIn: (input: { date?: LocalDate; energy?: number; mood?: number; sleepMinutes?: number; note?: string }): Promise<CommandResult> => runCommand(db, () => {
      const date = input.date ?? today(ctx);
      const validRating = (value: number | undefined) => value === undefined || (Number.isInteger(value) && value >= 1 && value <= 5);
      if (!isLocalDate(date) || !validRating(input.energy) || !validRating(input.mood) ||
          (input.sleepMinutes !== undefined && (!Number.isInteger(input.sleepMinutes) || input.sleepMinutes < 0 || input.sleepMinutes > 1440)) ||
          (input.note?.length ?? 0) > 1000) return invalid;
      const id = db.first<{ id: string }>('SELECT id FROM wellbeing_checkin WHERE local_date=?', [date])?.id ?? ctx.newId();
      db.run(
        `INSERT INTO wellbeing_checkin(id,local_date,energy_level,mood_level,sleep_minutes,note,created_at)
         VALUES (?,?,?,?,?,?,?) ON CONFLICT(local_date) DO UPDATE SET
          energy_level=COALESCE(excluded.energy_level,energy_level),
          mood_level=COALESCE(excluded.mood_level,mood_level),
          sleep_minutes=COALESCE(excluded.sleep_minutes,sleep_minutes),
          note=CASE WHEN ? THEN excluded.note ELSE note END,created_at=excluded.created_at`,
        [id, date, input.energy ?? null, input.mood ?? null, input.sleepMinutes ?? null,
          input.note?.trim() ?? '', ctx.clock.now().toISOString(), Number(input.note !== undefined)],
      );
      appendEvent(ctx, 'recovery.checkin_saved', id, { date });
      return { ok: true, changed: true, id };
    }),

    /** @deprecated Marks the day only. Screens should use lowDayFlow. */
    startLowDay: (reason = ''): Promise<CommandResult> => runCommand(db, () => {
      const date = today(ctx);
      const active = db.first<{ id: string }>(
        `SELECT id FROM low_day_session WHERE local_date=? AND status='active'`, [date],
      );
      if (active) return { ok: true, changed: false, id: active.id };
      const id = ctx.newId();
      db.run('INSERT INTO low_day_session(id,local_date,started_at,reason) VALUES (?,?,?,?)',
        [id, date, ctx.clock.now().toISOString(), reason.trim()]);
      appendEvent(ctx, 'recovery.low_day_started', id, { date });
      return { ok: true, changed: true, id };
    }),

    endLowDay: (): Promise<CommandResult> => runCommand(db, () => {
      const active = db.first<{ id: string }>(
        `SELECT id FROM low_day_session WHERE local_date=? AND status='active' ORDER BY started_at DESC LIMIT 1`, [today(ctx)],
      );
      if (!active) return { ok: true, changed: false };
      db.run(`UPDATE low_day_session SET status='ended',ended_at=? WHERE id=?`,
        [ctx.clock.now().toISOString(), active.id]);
      appendEvent(ctx, 'recovery.low_day_ended', active.id);
      return { ok: true, changed: true };
    }),

    latestCheckIn: () => db.first<{ date: LocalDate; energy: number | null; mood: number | null; sleepMinutes: number | null; note: string }>(
      `SELECT local_date AS date,energy_level AS energy,mood_level AS mood,
              sleep_minutes AS sleepMinutes,note
       FROM wellbeing_checkin ORDER BY local_date DESC LIMIT 1`,
    ),
    isLowDayActive: (date: LocalDate = today(ctx)): boolean => Boolean(db.first(
      `SELECT 1 AS x FROM low_day_session WHERE local_date=? AND status='active'`, [date],
    )),
  };
}
