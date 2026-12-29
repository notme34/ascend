import { appendEvent, Context, runCommand } from '../../core/events';
import { balance } from './rewards';

/** Rewards you define and pay for with Time Credits. */
export function customRewardCommands(ctx: Context) {
  const { db } = ctx;
  const entry = (key: string) => db.first<{ source_id: string; amount: number }>(
    'SELECT source_id, amount FROM ledger_entry WHERE dedupe_key = ?', [key]);
  const post = (key: string, seq: number, source: string, amount: number) => db.run(
    `INSERT INTO ledger_entry(dedupe_key, event_seq, source_id, currency, amount, rule_version)
     VALUES (?,?,?,'time_minutes',?,0)`, [key, seq, source, amount]);

  return {
    create: (title: string, price: number) => runCommand(db, () => {
      if (!title.trim() || !Number.isInteger(price) || price < 1 || price > 10_000) return { ok: false, error: 'invalid' };
      const id = ctx.newId();
      db.run('INSERT INTO custom_reward VALUES (?,?,?)', [id, title.trim(), price]);
      return { ok: true, changed: true, id };
    }),

    /** requestId is created once per tap, so a repeat cannot charge twice. */
    redeem: (rewardId: string, requestId: string) => runCommand(db, () => {
      if (!requestId) return { ok: false, error: 'invalid' };
      const previous = entry(`spend:${requestId}`);
      if (previous) {
        return previous.source_id === rewardId ? { ok: true, changed: false } : { ok: false, error: 'invalid' };
      }
      const reward = db.first<{ price: number }>('SELECT price FROM custom_reward WHERE id = ?', [rewardId]);
      if (!reward) return { ok: false, error: 'not_found' };
      if (balance(db, 'time_minutes') < reward.price) return { ok: false, error: 'insufficient' };
      const seq = appendEvent(ctx, 'credits.spent', rewardId, { requestId });
      post(`spend:${requestId}`, seq, rewardId, -reward.price);
      return { ok: true, changed: true };
    }),

    refund: (requestId: string) => runCommand(db, () => {
      const spent = entry(`spend:${requestId}`);
      if (!spent) return { ok: false, error: 'not_found' };
      if (entry(`refund:${requestId}`)) return { ok: true, changed: false };
      const seq = appendEvent(ctx, 'credits.refunded', spent.source_id, { requestId });
      post(`refund:${requestId}`, seq, spent.source_id, -spent.amount);
      return { ok: true, changed: true };
    }),
  };
}
