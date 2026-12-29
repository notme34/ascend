import { appendEvent, Context, runCommand, CommandResult, today } from '../../core/events';
import { ScenarioItem, validateScenario } from './scenarios';

const PLAN_TYPES = new Set(['routine_occurrence', 'task_occurrence', 'workout']);

/**
 * Turns a reviewed draft into that day's plan. It changes the plan only: no due date, completion
 * or reward is touched. An earlier plan for the day is kept, marked 'moved'.
 */
export function applyScenario(ctx: Context, scenarioId: string): Promise<CommandResult> {
  const { db } = ctx;
  return runCommand(db, () => {
    const scenario = db.first<{ status: string; local_date: string }>(
      'SELECT status,local_date FROM planning_scenario WHERE id=?', [scenarioId]);
    if (!scenario) return { ok: false, error: 'not_found' };
    if (scenario.status === 'applied') return { ok: true, changed: false, id: scenarioId };
    if (scenario.status !== 'draft' || scenario.local_date < today(ctx)) return { ok: false, error: 'blocked' };
    const items = db.all<ScenarioItem & { id: string }>(
      `SELECT id,source_type AS sourceType,source_id AS sourceId,title,start_minute AS startMinute,
        duration_minutes AS durationMinutes,priority,locked FROM planning_scenario_item
       WHERE scenario_id=? ORDER BY start_minute`, [scenarioId]);
    if (!items.length || validateScenario(items).length) return { ok: false, error: 'invalid' };
    db.run("UPDATE daily_plan_item SET status='moved' WHERE local_date=? AND status='planned'", [scenario.local_date]);
    items.forEach((item, order) => {
      db.run(`INSERT INTO daily_plan_item(id,local_date,entity_type,entity_id,title_snapshot,start_minute,duration_minutes,priority,sort_order)
        VALUES (?,?,?,?,?,?,?,?,?)`,
      [ctx.newId(), scenario.local_date, PLAN_TYPES.has(item.sourceType) ? item.sourceType : 'custom',
        item.sourceId ?? null, item.title, item.startMinute, item.durationMinutes, item.priority, order]);
    });
    db.run("UPDATE planning_scenario SET status='applied',applied_at=? WHERE id=?", [ctx.clock.now().toISOString(), scenarioId]);
    appendEvent(ctx, 'scenario.applied', scenarioId, { date: scenario.local_date, items: items.length });
    return { ok: true, changed: true, id: scenarioId };
  });
}
