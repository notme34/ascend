import { appendEvent, Context, runCommand } from '../../core/events';
import { balance } from '../rewards/rewards';

interface AchievementDefinition {
  key: string;
  title: string;
  description: string;
  metric: 'task_completions' | 'routine_completions' | 'workout_completions' | 'xp_total';
  threshold: number;
}

const CATALOG: AchievementDefinition[] = [
  { key: 'first_task', title: 'First Step', description: 'Complete your first task.', metric: 'task_completions', threshold: 1 },
  { key: 'tasks_25', title: 'Building Momentum', description: 'Complete 25 tasks.', metric: 'task_completions', threshold: 25 },
  { key: 'tasks_100', title: 'Reliable Progress', description: 'Complete 100 tasks.', metric: 'task_completions', threshold: 100 },
  { key: 'first_routine', title: 'Routine Established', description: 'Complete your first routine occurrence.', metric: 'routine_completions', threshold: 1 },
  { key: 'routines_50', title: 'Consistency in Motion', description: 'Complete 50 routine occurrences.', metric: 'routine_completions', threshold: 50 },
  { key: 'first_workout', title: 'Training Logged', description: 'Complete your first workout session.', metric: 'workout_completions', threshold: 1 },
  { key: 'workouts_10', title: 'Training Habit', description: 'Complete 10 workout sessions.', metric: 'workout_completions', threshold: 10 },
  { key: 'xp_500', title: 'Growing Experience', description: 'Earn 500 XP.', metric: 'xp_total', threshold: 500 },
];

function xpRequiredForLevel(level: number): number {
  return 50 * (level - 1) * level;
}

export function progressionQueries(ctx: Context) {
  return {
    level: () => {
      const xp = Math.max(0, balance(ctx.db, 'xp'));
      let level = 1;
      while (level < 1000 && xp >= xpRequiredForLevel(level + 1)) level++;
      const currentFloor = xpRequiredForLevel(level);
      const nextFloor = xpRequiredForLevel(level + 1);
      return { xp, level, currentLevelXp: xp - currentFloor, nextLevelXp: nextFloor - currentFloor,
        progress: Math.max(0, Math.min(1, (xp - currentFloor) / (nextFloor - currentFloor))) };
    },
    achievements: () => ctx.db.all(
      `SELECT a.achievement_key AS key,a.title,a.description,
              u.unlocked_at AS unlockedAt
       FROM achievement a LEFT JOIN achievement_unlock u ON u.achievement_id=a.id
       WHERE a.enabled=1 ORDER BY u.unlocked_at IS NULL,a.title`,
    ),
  };
}

/** Installs the built-in catalogue and unlocks eligible achievements exactly once. */
export function progressionCommands(ctx: Context) {
  const { db } = ctx;
  return {
    evaluateAchievements: () => runCommand(db, () => {
      for (const item of CATALOG) {
        db.run(
          `INSERT OR IGNORE INTO achievement(id,achievement_key,title,description,threshold)
           VALUES (?,?,?,?,?)`,
          [`achievement:${item.key}`, item.key, item.title, item.description, item.threshold],
        );
      }
      const metrics: Record<AchievementDefinition['metric'], number> = {
        task_completions: db.first<{ n: number }>("SELECT COUNT(*) AS n FROM task_occurrence WHERE status='done'")!.n,
        routine_completions: db.first<{ n: number }>("SELECT COUNT(*) AS n FROM occurrence WHERE status='done'")!.n,
        workout_completions: db.first<{ n: number }>("SELECT COUNT(*) AS n FROM workout_session WHERE status='completed'")!.n,
        xp_total: Math.max(0, balance(db, 'xp')),
      };
      let unlocked = 0;
      for (const item of CATALOG) {
        if (metrics[item.metric] < item.threshold) continue;
        const id = `achievement:${item.key}`;
        if (db.first('SELECT 1 AS x FROM achievement_unlock WHERE achievement_id=?', [id])) continue;
        const seq = appendEvent(ctx, 'progression.achievement_unlocked', id,
          { achievementKey: item.key, metric: item.metric, value: metrics[item.metric] });
        db.run('INSERT OR IGNORE INTO achievement_unlock(id,achievement_id,unlocked_at,source_event_seq) VALUES (?,?,?,?)',
          [ctx.newId(), id, ctx.clock.now().toISOString(), seq]);
        unlocked++;
      }
      return { ok: true, changed: unlocked > 0 };
    }),
  };
}
