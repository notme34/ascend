import type { Db } from '../../core/db';

export type Currency = 'xp' | 'time_minutes';
export type Difficulty = 1 | 2 | 3;

export interface RewardRules {
  version: number;
  award: Record<Difficulty, Record<Currency, number>>;
  /** How many days back a routine can still be completed. */
  completionWindowDays: number;
  /** Most screen-time minutes that routines can earn in one day. */
  dailyMinuteCap: number;
}

/** Starting values. Change them here and raise the version. */
export const DEFAULT_RULES: RewardRules = {
  version: 2,
  award: {
    1: { xp: 10, time_minutes: 5 },
    2: { xp: 20, time_minutes: 10 },
    3: { xp: 35, time_minutes: 15 },
  },
  completionWindowDays: 1,
  dailyMinuteCap: 120,
};

export function award(db: Db, rules: RewardRules, eventSeq: number, sourceId: string, cycle: number, difficulty: Difficulty): void {
  for (const currency of ['xp', 'time_minutes'] as const) {
    let amount = rules.award[difficulty][currency];
    if (currency === 'time_minutes') amount = Math.min(amount, rules.dailyMinuteCap - earnedOn(db, eventSeq));
    if (amount <= 0) continue;
    db.run(
      `INSERT INTO ledger_entry(dedupe_key, event_seq, source_id, currency, amount, rule_version)
       VALUES (?,?,?,?,?,?)`,
      [`${sourceId}:${cycle}:${currency}:award`, eventSeq, sourceId, currency, amount, rules.version],
    );
  }
}

/** Net minutes earned from routines on the same day as the given event. */
function earnedOn(db: Db, eventSeq: number): number {
  return db.first<{ total: number }>(
    `SELECT COALESCE(SUM(l.amount), 0) AS total
     FROM ledger_entry l JOIN domain_event e ON e.seq = l.event_seq
     WHERE l.currency = 'time_minutes' AND e.type IN ('routine.completed','routine.undone','task.completed','task.undone')
       AND e.local_date = (SELECT local_date FROM domain_event WHERE seq = ?)`, [eventSeq])!.total;
}

/** Reverses what was actually paid, even if the rules have changed since. */
export function reverse(db: Db, eventSeq: number, sourceId: string, cycle: number): void {
  for (const currency of ['xp', 'time_minutes'] as const) {
    db.run(
      `INSERT INTO ledger_entry(dedupe_key, event_seq, source_id, currency, amount, rule_version)
       SELECT ?, ?, source_id, currency, -amount, rule_version FROM ledger_entry WHERE dedupe_key = ?`,
      [`${sourceId}:${cycle}:${currency}:reversal`, eventSeq, `${sourceId}:${cycle}:${currency}:award`],
    );
  }
}

export function balance(db: Db, currency: Currency): number {
  return db.first<{ total: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM ledger_entry WHERE currency = ?', [currency],
  )!.total;
}
