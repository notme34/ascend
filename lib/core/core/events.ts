import type { Db } from './db';
import { Clock, localDateFor } from './dates';

export interface Context {
  db: Db;
  clock: Clock;
  dayStartHour: number;
  newId(): string;
}

export const today = (ctx: Context) =>
  localDateFor(ctx.clock.now(), ctx.clock.timeZone(), ctx.dayStartHour);

/** Call only inside a transaction, together with the change it describes. */
export function appendEvent(ctx: Context, type: string, aggregateId: string, payload: object = {}): number {
  ctx.db.run(
    `INSERT INTO domain_event(type, aggregate_id, payload, occurred_at, time_zone, local_date)
     VALUES (?,?,?,?,?,?)`,
    [type, aggregateId, JSON.stringify(payload), ctx.clock.now().toISOString(), ctx.clock.timeZone(), today(ctx)],
  );
  return ctx.db.first<{ seq: number }>('SELECT last_insert_rowid() AS seq')!.seq;
}

export type CommandResult =
  | { ok: true; changed: boolean; id?: string }
  | { ok: false; error: 'not_found' | 'invalid' | 'insufficient' | 'blocked' | 'storage' };

/** Runs a command in one transaction and turns storage failures into a result. */
export async function runCommand(db: Db, work: () => CommandResult): Promise<CommandResult> {
  try {
    return db.transaction(work);
  } catch {
    return { ok: false, error: 'storage' };
  }
}
