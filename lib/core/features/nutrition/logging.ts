import { isLocalDate, LocalDate } from '../../core/dates';
import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'other';
const invalid: CommandResult = { ok: false, error: 'invalid' };

/** Food journaling is descriptive and non-restrictive; it does not set calorie limits or weight-loss targets. */
export function nutritionCommands(ctx: Context) {
  const { db } = ctx;
  return {
    addMeal: (input: { date: LocalDate; mealType: MealType; description: string; portionNote?: string }): Promise<CommandResult> => runCommand(db, () => {
      const description = input.description.trim();
      if (!isLocalDate(input.date) || !['breakfast','lunch','dinner','snack','other'].includes(input.mealType) ||
          !description || description.length > 500) return invalid;
      const id = ctx.newId();
      db.run(
        `INSERT INTO food_log_entry(id,local_date,logged_at,meal_type,description,portion_note,created_at)
         VALUES (?,?,?,?,?,?,?)`,
        [id, input.date, ctx.clock.now().toISOString(), input.mealType, description,
          input.portionNote?.trim() ?? '', ctx.clock.now().toISOString()],
      );
      appendEvent(ctx, 'nutrition.meal_logged', id, { date: input.date, mealType: input.mealType });
      return { ok: true, changed: true, id };
    }),

    addWater: (date: LocalDate, amountMl: number): Promise<CommandResult> => runCommand(db, () => {
      if (!isLocalDate(date) || !Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000) return invalid;
      const id = ctx.newId();
      db.run('INSERT INTO hydration_log(id,local_date,amount_ml,logged_at) VALUES (?,?,?,?)',
        [id, date, amountMl, ctx.clock.now().toISOString()]);
      appendEvent(ctx, 'nutrition.hydration_logged', id, { date, amountMl });
      return { ok: true, changed: true, id };
    }),

    dayLog: (date: LocalDate) => ({
      meals: db.all(`SELECT id,meal_type AS mealType,description,portion_note AS portionNote,logged_at AS loggedAt
        FROM food_log_entry WHERE local_date=? ORDER BY logged_at`, [date]),
      hydrationMl: db.first<{ total: number }>(
        'SELECT COALESCE(SUM(amount_ml),0) AS total FROM hydration_log WHERE local_date=?', [date],
      )!.total,
    }),
  };
}
