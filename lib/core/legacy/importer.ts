import { appendEvent, Context, today } from '../core/events';
import { NewRoutine, toMask } from '../features/routines/routines';
import { balance, Currency } from '../features/rewards/rewards';

export interface LegacySource {
  /** Returns the raw stored strings. Must never write. */
  readRaw(): Promise<Record<string, string>>;
}

export interface ImportPlan {
  routines: NewRoutine[];
  balances: Record<Currency, number>;
}

/** Written once the existing storage format is known. Throws on data it cannot read. */
export type LegacyParser = (raw: Record<string, string>) => ImportPlan;

export type ImportResult =
  | { status: 'imported'; routines: number }
  | { status: 'already_imported' }
  | { status: 'failed'; reason: string };

export async function importLegacy(ctx: Context, source: LegacySource, parse: LegacyParser): Promise<ImportResult> {
  const { db } = ctx;
  if (db.first(`SELECT 1 AS x FROM meta WHERE key = 'legacy_import'`)) return { status: 'already_imported' };
  try {
    const raw = await source.readRaw();
    // Committed on its own, so the copy survives a failed import.
    db.transaction(() => {
      for (const [key, value] of Object.entries(raw)) {
        db.run('INSERT OR REPLACE INTO legacy_backup VALUES (?,?)', [key, value]);
      }
    });
    const plan = parse(raw);
    return db.transaction((): ImportResult => {
      // Checked again: another call may have finished while this one was reading.
      if (db.first(`SELECT 1 AS x FROM meta WHERE key = 'legacy_import'`)) return { status: 'already_imported' };
      const before = { xp: balance(db, 'xp'), time_minutes: balance(db, 'time_minutes') };
      for (const r of plan.routines) {
        const mask = toMask(r.weekdays);
        if (mask === null || !r.title.trim()) throw new Error(`Unreadable routine: ${JSON.stringify(r.title)}`);
        const id = ctx.newId();
        db.run('INSERT INTO routine(id, title, difficulty) VALUES (?,?,?)', [id, r.title.trim(), r.difficulty]);
        db.run('INSERT INTO schedule_version VALUES (?,?,?)', [id, today(ctx), mask]);
      }
      const seq = appendEvent(ctx, 'legacy.imported', 'legacy');
      for (const currency of ['xp', 'time_minutes'] as const) {
        const amount = plan.balances[currency];
        if (!Number.isInteger(amount) || amount < 0) throw new Error(`Invalid ${currency} balance`);
        if (amount > 0) {
          db.run(
            `INSERT INTO ledger_entry(dedupe_key, event_seq, source_id, currency, amount, rule_version)
             VALUES (?,?,'legacy',?,?,0)`, [`legacy:${currency}`, seq, currency, amount]);
        }
        if (balance(db, currency) - before[currency] !== amount) throw new Error(`${currency} did not reconcile`);
      }
      db.run(`INSERT INTO meta VALUES ('legacy_import', ?)`, [ctx.clock.now().toISOString()]);
      return { status: 'imported', routines: plan.routines.length };
    });
  } catch (e) {
    return { status: 'failed', reason: e instanceof Error ? e.message : String(e) };
  }
}
