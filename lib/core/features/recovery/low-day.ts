import { appendEvent, Context, runCommand, CommandResult, today } from '../../core/events';
import { materialize } from '../routines/routines';
import { materializeTasks } from '../tasks/tasks';

export interface LowDayItem {
  kind: 'routine_occurrence' | 'task_occurrence';
  id: string;
  title: string;
  essential: boolean;
  /** Starting choice for the preview screen. Essentials are never pre-selected. */
  suggested: boolean;
}
export type LowDayChoice = Pick<LowDayItem, 'kind' | 'id'>;

const TABLE = { routine_occurrence: 'occurrence', task_occurrence: 'task_occurrence' } as const;
const PREFIX = { routine_occurrence: 'routine', task_occurrence: 'task' } as const;

/** Preview, then apply only what the user picked; ending restores only what they pick again. */
export function lowDayFlow(ctx: Context) {
  const { db } = ctx;
  const ensureToday = () => {
    materialize(ctx, today(ctx), today(ctx));
    materializeTasks(ctx, today(ctx), today(ctx));
  };
  const activeSession = () => db.first<{ id: string }>(
    "SELECT id FROM low_day_session WHERE local_date=? AND status='active'", [today(ctx)])?.id ?? null;

  return {
    preview(): LowDayItem[] {
      ensureToday();
      return db.all<{ kind: LowDayItem['kind']; id: string; title: string; essential: number }>(
        `SELECT 'routine_occurrence' AS kind,o.id,r.title,r.essential FROM occurrence o JOIN routine r ON r.id=o.routine_id
          WHERE o.local_date=? AND o.status='pending'
         UNION ALL
         SELECT 'task_occurrence',o.id,o.title_snapshot,t.essential FROM task_occurrence o JOIN task t ON t.id=o.task_id
          WHERE o.due_date=? AND o.status='pending'
         ORDER BY essential DESC,title`, [today(ctx), today(ctx)],
      ).map((i) => ({ kind: i.kind, id: i.id, title: i.title, essential: Boolean(i.essential), suggested: !i.essential }));
    },

    apply(choices: LowDayChoice[], reason = ''): Promise<CommandResult> {
      return runCommand(db, () => {
        const date = today(ctx);
        // Validate everything first so a bad choice changes nothing.
        for (const c of choices) {
          const day = c.kind === 'routine_occurrence' ? 'local_date' : 'due_date';
          if (!TABLE[c.kind] || !db.first(`SELECT 1 AS x FROM ${TABLE[c.kind]} WHERE id=? AND ${day}=?`, [c.id, date])) {
            return { ok: false, error: 'invalid' };
          }
        }
        let session = activeSession();
        if (!session) {
          session = ctx.newId();
          db.run('INSERT INTO low_day_session(id,local_date,started_at,reason) VALUES (?,?,?,?)',
            [session, date, ctx.clock.now().toISOString(), reason.trim().slice(0, 300)]);
          appendEvent(ctx, 'recovery.low_day_started', session, { date });
        }
        for (const c of choices) {
          const changed = db.run(`UPDATE ${TABLE[c.kind]} SET status='excused' WHERE id=? AND status='pending'`, [c.id]).changes;
          if (!changed) continue;
          db.run(`INSERT INTO low_day_adjustment(id,session_id,entity_type,entity_id,original_status,adjustment,created_at)
            VALUES (?,?,?,?,'pending','excused',?)`, [ctx.newId(), session, c.kind, c.id, ctx.clock.now().toISOString()]);
          appendEvent(ctx, `${PREFIX[c.kind]}.excused`, c.id, { reason: 'low day', sessionId: session });
        }
        return { ok: true, changed: true, id: session };
      });
    },

    adjustments(): LowDayChoice[] {
      const session = activeSession();
      return session ? db.all<LowDayChoice>(
        'SELECT entity_type AS kind,entity_id AS id FROM low_day_adjustment WHERE session_id=?', [session]) : [];
    },

    end(restore: LowDayChoice[] = []): Promise<CommandResult> {
      return runCommand(db, () => {
        const session = activeSession();
        if (!session) return { ok: true, changed: false };
        for (const c of restore) {
          if (!db.first('SELECT 1 AS x FROM low_day_adjustment WHERE session_id=? AND entity_type=? AND entity_id=?', [session, c.kind, c.id])) continue;
          const changed = db.run(`UPDATE ${TABLE[c.kind]} SET status='pending' WHERE id=? AND status='excused'`, [c.id]).changes;
          if (changed) appendEvent(ctx, `${PREFIX[c.kind]}.restored`, c.id, { reason: 'low day ended' });
        }
        db.run("UPDATE low_day_session SET status='ended',ended_at=? WHERE id=?", [ctx.clock.now().toISOString(), session]);
        appendEvent(ctx, 'recovery.low_day_ended', session);
        return { ok: true, changed: true, id: session };
      });
    },
  };
}
