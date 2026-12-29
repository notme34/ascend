import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';

export interface NewReminder {
  title: string;
  entityType: 'task' | 'routine' | 'workout' | 'hydration' | 'custom';
  entityId?: string;
  localTime: string;
  weekdays?: number[];
  enabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
}
const invalid: CommandResult = { ok: false, error: 'invalid' };
const validTime = (value: string | undefined) => value === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function reminderCommands(ctx: Context) {
  const { db } = ctx;
  return {
    create: (input: NewReminder): Promise<CommandResult> => runCommand(db, () => {
      const title = input.title.trim();
      const weekdays = input.weekdays ?? [0, 1, 2, 3, 4, 5, 6];
      if (!title || title.length > 120 || !validTime(input.localTime) ||
          !validTime(input.quietHoursStart) || !validTime(input.quietHoursEnd) ||
          !['task','routine','workout','hydration','custom'].includes(input.entityType) ||
          !weekdays.length || weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return invalid;
      const mask = weekdays.reduce((m, d) => m | (1 << d), 0);
      const id = ctx.newId();
      db.run(
        `INSERT INTO reminder_rule(id,entity_type,entity_id,title,local_time,weekdays_mask,enabled,
                                   quiet_hours_start,quiet_hours_end,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, input.entityType, input.entityId ?? null, title, input.localTime, mask,
          Number(input.enabled ?? true), input.quietHoursStart ?? null, input.quietHoursEnd ?? null,
          ctx.clock.now().toISOString()],
      );
      appendEvent(ctx, 'reminder.created', id, { entityType: input.entityType, entityId: input.entityId ?? null });
      return { ok: true, changed: true, id };
    }),

    setEnabled: (id: string, enabled: boolean): Promise<CommandResult> => runCommand(db, () => {
      const exists = db.first('SELECT 1 AS x FROM reminder_rule WHERE id=?', [id]);
      if (!exists) return { ok: false, error: 'not_found' };
      db.run('UPDATE reminder_rule SET enabled=? WHERE id=?', [Number(enabled), id]);
      appendEvent(ctx, 'reminder.enabled_changed', id, { enabled });
      return { ok: true, changed: true };
    }),

    remove: (id: string): Promise<CommandResult> => runCommand(db, () => {
      const deleted = db.run('DELETE FROM reminder_rule WHERE id=?', [id]).changes;
      if (!deleted) return { ok: false, error: 'not_found' };
      appendEvent(ctx, 'reminder.deleted', id);
      return { ok: true, changed: true };
    }),

    list: (enabledOnly = false) => db.all(
      `SELECT id,entity_type AS entityType,entity_id AS entityId,title,local_time AS localTime,
              weekdays_mask AS weekdaysMask,enabled,quiet_hours_start AS quietHoursStart,
              quiet_hours_end AS quietHoursEnd FROM reminder_rule ${enabledOnly ? 'WHERE enabled=1' : ''}
       ORDER BY local_time,title`,
    ),
  };
}
