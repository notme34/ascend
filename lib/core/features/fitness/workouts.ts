import { isLocalDate, LocalDate } from '../../core/dates';
import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';

const invalid: CommandResult = { ok: false, error: 'invalid' };

export function workoutCommands(ctx: Context) {
  const { db } = ctx;
  return {
    create: (title: string, date: LocalDate, notes = ''): Promise<CommandResult> => runCommand(db, () => {
      const clean = title.trim();
      if (!clean || clean.length > 100 || !isLocalDate(date)) return invalid;
      const id = ctx.newId();
      db.run('INSERT INTO workout_session(id,title,local_date,notes) VALUES (?,?,?,?)', [id, clean, date, notes.trim()]);
      appendEvent(ctx, 'workout.created', id, { date });
      return { ok: true, changed: true, id };
    }),

    addExercise: (sessionId: string, exerciseName: string, input: {
      sets?: number; reps?: number; durationSeconds?: number; restSeconds?: number; notes?: string;
    } = {}): Promise<CommandResult> => runCommand(db, () => {
      const name = exerciseName.trim();
      const session = db.first<{ status: string }>('SELECT status FROM workout_session WHERE id=?', [sessionId]);
      if (!session) return { ok: false, error: 'not_found' };
      const validOptional = (n: number | undefined, min: number, max: number) =>
        n === undefined || (Number.isInteger(n) && n >= min && n <= max);
      if (!name || name.length > 120 || session.status !== 'planned' ||
          !validOptional(input.sets, 1, 100) || !validOptional(input.reps, 1, 1000) ||
          !validOptional(input.durationSeconds, 1, 86400) || !validOptional(input.restSeconds, 0, 3600)) return invalid;
      const id = ctx.newId();
      const order = db.first<{ n: number }>('SELECT COUNT(*) AS n FROM workout_exercise WHERE session_id=?', [sessionId])!.n;
      db.run(
        `INSERT INTO workout_exercise(id,session_id,exercise_name,sort_order,sets,reps,duration_seconds,rest_seconds,notes)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [id, sessionId, name, order, input.sets ?? null, input.reps ?? null,
          input.durationSeconds ?? null, input.restSeconds ?? null, input.notes?.trim() ?? ''],
      );
      appendEvent(ctx, 'workout.exercise_added', sessionId, { exerciseId: id, exerciseName: name });
      return { ok: true, changed: true, id };
    }),

    complete: (sessionId: string): Promise<CommandResult> => runCommand(db, () => {
      const session = db.first<{ status: string }>('SELECT status FROM workout_session WHERE id=?', [sessionId]);
      if (!session) return { ok: false, error: 'not_found' };
      if (session.status === 'completed') return { ok: true, changed: false };
      if (session.status !== 'planned') return invalid;
      const count = db.first<{ n: number }>('SELECT COUNT(*) AS n FROM workout_exercise WHERE session_id=?', [sessionId])!.n;
      if (count === 0) return invalid;
      db.run(`UPDATE workout_session SET status='completed',started_at=COALESCE(started_at,?),ended_at=? WHERE id=?`,
        [ctx.clock.now().toISOString(), ctx.clock.now().toISOString(), sessionId]);
      appendEvent(ctx, 'workout.completed', sessionId, { exerciseCount: count });
      return { ok: true, changed: true };
    }),

    skip: (sessionId: string): Promise<CommandResult> => runCommand(db, () => {
      const session = db.first<{ status: string }>('SELECT status FROM workout_session WHERE id=?', [sessionId]);
      if (!session) return { ok: false, error: 'not_found' };
      if (session.status === 'skipped') return { ok: true, changed: false };
      if (session.status === 'completed') return invalid;
      db.run(`UPDATE workout_session SET status='skipped' WHERE id=?`, [sessionId]);
      appendEvent(ctx, 'workout.skipped', sessionId);
      return { ok: true, changed: true };
    }),

    list: (date: LocalDate) => db.all<{ id: string; title: string; localDate: LocalDate; status: string; exerciseCount: number }>(
      `SELECT s.id,s.title,s.local_date AS localDate,s.status,
         (SELECT COUNT(*) FROM workout_exercise e WHERE e.session_id=s.id) AS exerciseCount
       FROM workout_session s WHERE s.local_date=? ORDER BY s.title`, [date]),
  };
}
