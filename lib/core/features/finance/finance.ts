import { isLocalDate, LocalDate } from '../../core/dates';
import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';

export type FinanceKind = 'income' | 'expense' | 'goal_contribution' | 'goal_withdrawal';
export interface FinanceTransactionInput {
  kind: FinanceKind;
  amountMinor: number;
  currency: string;
  category: string;
  description?: string;
  occurredOn: LocalDate;
  goalId?: string;
}
export interface FinanceSummary {
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  savingsContributionMinor: number;
  savingsWithdrawalMinor: number;
}

const invalid: CommandResult = { ok: false, error: 'invalid' };
const validCurrency = (currency: string) => /^[A-Z]{3}$/.test(currency);

export function financeCommands(ctx: Context) {
  const { db } = ctx;
  return {
    record: (input: FinanceTransactionInput): Promise<CommandResult> => runCommand(db, () => {
      const category = input.category.trim();
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 ||
          !validCurrency(input.currency) || !category || category.length > 60 || !isLocalDate(input.occurredOn)) return invalid;
      const goalId = input.goalId ?? null;
      if ((input.kind === 'goal_contribution' || input.kind === 'goal_withdrawal') !== Boolean(goalId)) return invalid;
      if (goalId) {
        const goal = db.first<{ currency: string }>(
          `SELECT currency FROM savings_goal WHERE id=? AND status IN ('active','paused')`, [goalId],
        );
        if (!goal) return { ok: false, error: 'not_found' };
        if (goal.currency !== input.currency) return invalid;
      }
      if (input.kind === 'goal_withdrawal' && goalId) {
        const saved = db.first<{ total: number }>(
          `SELECT COALESCE(SUM(CASE WHEN kind='goal_contribution' THEN amount_minor ELSE -amount_minor END),0) AS total
           FROM finance_transaction WHERE goal_id=?`, [goalId],
        )!.total;
        if (input.amountMinor > saved) return { ok: false, error: 'insufficient' };
      }
      const id = ctx.newId();
      db.run(
        `INSERT INTO finance_transaction(id,kind,amount_minor,currency,category,description,occurred_on,goal_id,created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [id, input.kind, input.amountMinor, input.currency, category, input.description?.trim() ?? '',
          input.occurredOn, goalId, ctx.clock.now().toISOString()],
      );
      appendEvent(ctx, `finance.${input.kind}`, id, { amountMinor: input.amountMinor, currency: input.currency, category });
      return { ok: true, changed: true, id };
    }),

    createBudget: (category: string, currency: string, month: string, limitMinor: number): Promise<CommandResult> => runCommand(db, () => {
      const normalized = category.trim();
      if (!normalized || normalized.length > 60 || !validCurrency(currency) ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !Number.isSafeInteger(limitMinor) || limitMinor <= 0) return invalid;
      const existing = db.first<{ id: string }>(
        'SELECT id FROM finance_budget WHERE category = ? AND currency = ? AND month = ?', [normalized, currency, month],
      );
      if (existing) {
        db.run('UPDATE finance_budget SET limit_minor = ? WHERE id = ?', [limitMinor, existing.id]);
        appendEvent(ctx, 'finance.budget_updated', existing.id, { limitMinor, month, category: normalized });
        return { ok: true, changed: true, id: existing.id };
      }
      const id = ctx.newId();
      db.run('INSERT INTO finance_budget(id,category,currency,month,limit_minor) VALUES (?,?,?,?,?)',
        [id, normalized, currency, month, limitMinor]);
      appendEvent(ctx, 'finance.budget_created', id, { limitMinor, month, category: normalized });
      return { ok: true, changed: true, id };
    }),

    createSavingsGoal: (title: string, currency: string, targetMinor: number, dueDate?: LocalDate): Promise<CommandResult> => runCommand(db, () => {
      const clean = title.trim();
      if (!clean || clean.length > 100 || !validCurrency(currency) || !Number.isSafeInteger(targetMinor) ||
          targetMinor <= 0 || (dueDate !== undefined && !isLocalDate(dueDate))) return invalid;
      const id = ctx.newId();
      db.run('INSERT INTO savings_goal(id,title,currency,target_minor,due_date,created_at) VALUES (?,?,?,?,?,?)',
        [id, clean, currency, targetMinor, dueDate ?? null, ctx.clock.now().toISOString()]);
      appendEvent(ctx, 'finance.savings_goal_created', id, { currency, targetMinor, dueDate: dueDate ?? null });
      return { ok: true, changed: true, id };
    }),

    summary: (month: string, currency: string): FinanceSummary | null => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !validCurrency(currency)) return null;
      const row = db.first<Omit<FinanceSummary, 'currency' | 'netMinor'>>(
        `SELECT
          COALESCE(SUM(CASE WHEN kind='income' THEN amount_minor ELSE 0 END),0) AS incomeMinor,
          COALESCE(SUM(CASE WHEN kind='expense' THEN amount_minor ELSE 0 END),0) AS expenseMinor,
          COALESCE(SUM(CASE WHEN kind='goal_contribution' THEN amount_minor ELSE 0 END),0) AS savingsContributionMinor,
          COALESCE(SUM(CASE WHEN kind='goal_withdrawal' THEN amount_minor ELSE 0 END),0) AS savingsWithdrawalMinor
         FROM finance_transaction WHERE substr(occurred_on,1,7)=? AND currency=?`, [month, currency],
      );
      if (!row) return null;
      return { ...row, currency, netMinor: row.incomeMinor - row.expenseMinor };
    },

    budgetStatus: (month: string, currency: string) => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !validCurrency(currency)) return [];
      return db.all<{ category: string; limitMinor: number; spentMinor: number; remainingMinor: number }>(
        `SELECT b.category, b.limit_minor AS limitMinor,
          COALESCE(SUM(t.amount_minor),0) AS spentMinor,
          b.limit_minor-COALESCE(SUM(t.amount_minor),0) AS remainingMinor
         FROM finance_budget b LEFT JOIN finance_transaction t
          ON t.category=b.category AND t.currency=b.currency AND substr(t.occurred_on,1,7)=b.month AND t.kind='expense'
         WHERE b.month=? AND b.currency=? GROUP BY b.id ORDER BY b.category`, [month, currency],
      );
    },

    savingsProgress: (goalId: string) => {
      const goal = db.first<{ id: string; title: string; currency: string; targetMinor: number; status: string }>(
        `SELECT id,title,currency,target_minor AS targetMinor,status FROM savings_goal WHERE id=?`, [goalId],
      );
      if (!goal) return null;
      const saved = db.first<{ total: number }>(
        `SELECT COALESCE(SUM(CASE WHEN kind='goal_contribution' THEN amount_minor ELSE -amount_minor END),0) AS total
         FROM finance_transaction WHERE goal_id=?`, [goalId],
      )!.total;
      return { ...goal, savedMinor: saved, remainingMinor: Math.max(0, goal.targetMinor - saved),
        progress: Math.max(0, Math.min(1, saved / goal.targetMinor)) };
    },
  };
}
