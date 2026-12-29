import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers';
import { taskCommands } from '../lib/core/features/tasks/tasks';
import { financeCommands } from '../lib/core/features/finance/finance';
import { workoutCommands } from '../lib/core/features/fitness/workouts';
import { nutritionCommands } from '../lib/core/features/nutrition/logging';
import { recoveryCommands } from '../lib/core/features/recovery/recovery';
import { screenTimeCommands } from '../lib/core/features/screen-time/usage';
import { buildDailyPlan } from '../lib/core/features/planning/planning';
import { balance } from '../lib/core/features/rewards/rewards';
import { progressionCommands, progressionQueries } from '../lib/core/features/progression/progression';
import { reminderCommands } from '../lib/core/features/reminders/reminders';

const everyDay = { kind: 'daily' as const, startDate: '2026-12-23' };

test('task engine materializes, completes, rewards and reverses recurring tasks', async () => {
  const s = setup();
  const commands = taskCommands(s.ctx);
  const created = await commands.create({ title: 'Read for class', difficulty: 2, recurrence: everyDay });
  assert.ok(created.ok && created.id);
  const today = commands.listForDay('2026-12-23');
  assert.equal(today.length, 1);
  assert.equal(today[0]!.status, 'pending');
  assert.deepEqual(await commands.complete(today[0]!.id), { ok: true, changed: true });
  assert.equal(balance(s.ctx.db, 'xp'), 20);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 10);
  assert.deepEqual(await commands.undo(today[0]!.id), { ok: true, changed: true });
  assert.equal(balance(s.ctx.db, 'xp'), 0);
  assert.deepEqual(await commands.complete(today[0]!.id), { ok: true, changed: true });
  assert.equal(balance(s.ctx.db, 'xp'), 20);
});

test('task dependencies block completion and dependency cycles are rejected', async () => {
  const s = setup();
  const commands = taskCommands(s.ctx);
  const first = await commands.create({ title: 'Prepare materials', difficulty: 1, recurrence: everyDay });
  const second = await commands.create({ title: 'Start project', difficulty: 1, recurrence: everyDay });
  assert.ok(first.ok && first.id && second.ok && second.id);
  assert.deepEqual(await commands.addDependency(second.id, first.id), { ok: true, changed: true });
  assert.deepEqual(await commands.addDependency(first.id, second.id), { ok: false, error: 'invalid' });
  const rows = commands.listForDay('2026-12-23');
  const later = rows.find((r) => r.taskId === second.id)!;
  const earlier = rows.find((r) => r.taskId === first.id)!;
  assert.deepEqual(await commands.complete(later.id), { ok: false, error: 'blocked' });
  assert.deepEqual(await commands.complete(earlier.id), { ok: true, changed: true });
  assert.deepEqual(await commands.complete(later.id), { ok: true, changed: true });
});

test('finance records use minor units and calculate budget and savings progress', async () => {
  const s = setup();
  const finance = financeCommands(s.ctx);
  const goal = await finance.createSavingsGoal('New headphones', 'USD', 12000);
  assert.ok(goal.ok && goal.id);
  assert.deepEqual(await finance.record({ kind: 'income', amountMinor: 50000, currency: 'USD', category: 'Allowance', occurredOn: '2026-12-23' }).then(r => ({ ok: r.ok, changed: r.ok && r.changed })), { ok: true, changed: true });
  await finance.record({ kind: 'expense', amountMinor: 7500, currency: 'USD', category: 'Transport', occurredOn: '2026-12-23' });
  await finance.record({ kind: 'goal_contribution', amountMinor: 3000, currency: 'USD', category: 'Savings', occurredOn: '2026-12-23', goalId: goal.id });
  await finance.createBudget('Transport', 'USD', '2026-12', 10000);
  assert.deepEqual(finance.summary('2026-12', 'USD'), {
    currency: 'USD', incomeMinor: 50000, expenseMinor: 7500, netMinor: 42500,
    savingsContributionMinor: 3000, savingsWithdrawalMinor: 0,
  });
  assert.equal(finance.budgetStatus('2026-12', 'USD')[0]!.remainingMinor, 2500);
  assert.equal(finance.savingsProgress(goal.id)!.savedMinor, 3000);
  assert.deepEqual(await finance.record({ kind: 'goal_contribution', amountMinor: 500, currency: 'EUR',
    category: 'Savings', occurredOn: '2026-12-23', goalId: goal.id }), { ok: false, error: 'invalid' });
  assert.deepEqual(await finance.record({ kind: 'goal_withdrawal', amountMinor: 4000, currency: 'USD',
    category: 'Savings', occurredOn: '2026-12-23', goalId: goal.id }), { ok: false, error: 'insufficient' });
});

test('workout and nutrition logs persist structured records', async () => {
  const s = setup();
  const workout = workoutCommands(s.ctx);
  const created = await workout.create('Strength session', '2026-12-23');
  assert.ok(created.ok && created.id);
  assert.ok((await workout.addExercise(created.id, 'Bodyweight squat', { sets: 3, reps: 10 })).ok);
  assert.ok((await workout.complete(created.id)).ok);
  assert.equal(workout.list('2026-12-23')[0]!.exerciseCount, 1);
  const nutrition = nutritionCommands(s.ctx);
  assert.ok((await nutrition.addMeal({ date: '2026-12-23', mealType: 'lunch', description: 'Rice, chicken and vegetables' })).ok);
  assert.ok((await nutrition.addWater('2026-12-23', 300)).ok);
  assert.equal(nutrition.dayLog('2026-12-23').hydrationMl, 300);
});

test('recovery supports check-ins and Low Day without requiring essential routines', async () => {
  const s = setup();
  const recovery = recoveryCommands(s.ctx);
  assert.ok((await recovery.saveCheckIn({ energy: 2, mood: 3, sleepMinutes: 450 })).ok);
  assert.equal(recovery.latestCheckIn()!.energy, 2);
  assert.ok((await recovery.startLowDay('Busy day')).ok);
  assert.equal(recovery.isLowDayActive(), true);
  assert.ok((await recovery.endLowDay()).ok);
  assert.equal(recovery.isLowDayActive(), false);
});

test('screen-time usage charges available Time Credits without creating a negative balance', async () => {
  const s = setup();
  const routines = (await import('../lib/core/features/routines/routines')).routineCommands(s.ctx);
  const reward = await routines.create({ title: 'Prepare school bag', difficulty: 1, weekdays: [2] });
  assert.ok(reward.ok && reward.id);
  const occurrenceId = `${reward.id}:2026-12-23`;
  (await import('../lib/core/features/routines/day')).dayList(s.ctx, '2026-12-23');
  await routines.complete(occurrenceId);
  const screenTime = screenTimeCommands(s.ctx);
  assert.ok((await screenTime.setRestriction('com.example.video', 'Video app', true)).ok);
  assert.equal(screenTime.focusPolicy('com.example.video'), 'credits_available');
  assert.equal(screenTime.accessDecision('com.example.video'), 'allowed');
  assert.ok((await screenTime.recordUsage({ sessionId: 'usage-session-1', packageName: 'com.example.video', startedAt: '2026-12-23T10:00:00Z',
    endedAt: '2026-12-23T10:04:00Z', durationSeconds: 240, source: 'usage_stats' })).ok);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 1);
  assert.equal(screenTime.accessDecision('com.example.video'), 'allowed');
  assert.deepEqual(await screenTime.recordUsage({ sessionId: 'usage-session-1', packageName: 'com.example.other',
    startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:04:00Z', durationSeconds: 240, source: 'usage_stats' }),
    { ok: false, error: 'invalid' });
  assert.deepEqual(await screenTime.recordUsage({ sessionId: 'usage-session-1', packageName: 'com.example.video',
    startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:04:00Z', durationSeconds: 240, source: 'usage_stats' }),
    { ok: true, changed: false, id: 'usage-session-1' });
  assert.equal(balance(s.ctx.db, 'time_minutes'), 1);
  assert.ok((await screenTime.recordUsage({ sessionId: 'usage-session-2', packageName: 'com.example.video', startedAt: '2026-12-23T10:05:00Z',
    endedAt: '2026-12-23T10:08:00Z', durationSeconds: 180, source: 'usage_stats' })).ok);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 0);
  assert.equal(screenTime.focusPolicy('com.example.video'), 'credits_exhausted');
  assert.equal(screenTime.accessDecision('com.example.video'), 'blocked_no_credits');
  assert.deepEqual(await screenTime.recordUsage({ sessionId: 'legacy-accessibility-source', packageName: 'com.example.video',
    startedAt: '2026-12-23T10:10:00Z', endedAt: '2026-12-23T10:11:00Z', durationSeconds: 60,
    source: 'accessibility' as never }), { ok: false, error: 'invalid' });
});

test('daily planner respects existing blocks and leaves overflow unscheduled', () => {
  const plan = buildDailyPlan([
    { id: 'a', title: 'Study', durationMinutes: 60, priority: 4, essential: true },
    { id: 'b', title: 'Clean room', durationMinutes: 45, priority: 2 },
  ], { startMinute: 540, endMinute: 660 }, [{ startMinute: 570, endMinute: 600 }]);
  assert.deepEqual(plan.scheduled.map((p) => [p.id, p.startMinute, p.endMinute]), [['a', 600, 660]]);
  assert.equal(plan.unscheduled[0]!.candidate.id, 'b');
});


test('task schedule versions preserve old occurrences and support subtasks/archive', async () => {
  const s = setup();
  const tasks = taskCommands(s.ctx);
  const created = await tasks.create({ title: 'Prepare project', difficulty: 1,
    recurrence: { kind: 'once', startDate: '2026-12-23' } });
  assert.ok(created.ok && created.id);
  const subtask = await tasks.addSubtask(created.id, 'Collect materials');
  assert.ok(subtask.ok && subtask.id);
  assert.deepEqual(await tasks.setSubtaskDone(subtask.id, true), { ok: true, changed: true });
  s.time.iso = '2026-12-24T10:00:00Z';
  assert.deepEqual(await tasks.reschedule(created.id, { kind: 'daily', startDate: '2026-12-24' }), { ok: true, changed: true });
  assert.equal(tasks.listForDay('2026-12-23').length, 1);
  assert.equal(tasks.listForDay('2026-12-24').length, 1);
  assert.deepEqual(await tasks.archive(created.id), { ok: true, changed: true });
  assert.equal(tasks.listForDay('2026-12-25').length, 0);
});

test('routine occurrences marked excused cannot be completed without restoration', async () => {
  const s = setup();
  const routines = (await import('../lib/core/features/routines/routines')).routineCommands(s.ctx);
  const created = await routines.create({ title: 'Read', difficulty: 1, weekdays: [2] });
  assert.ok(created.ok && created.id);
  const id = `${created.id}:2026-12-23`;
  (await import('../lib/core/features/routines/day')).dayList(s.ctx, '2026-12-23');
  assert.deepEqual(await routines.excuse(id, 'Not possible today'), { ok: true, changed: true });
  assert.deepEqual(await routines.complete(id), { ok: false, error: 'invalid' });
  assert.equal(balance(s.ctx.db, 'xp'), 0);
  assert.deepEqual(await routines.restore(id), { ok: true, changed: true });
  assert.deepEqual(await routines.complete(id), { ok: true, changed: true });
});

test('reminders persist and progression unlocks achievements idempotently', async () => {
  const s = setup();
  const reminders = reminderCommands(s.ctx);
  const reminder = await reminders.create({ title: 'Read reminder', entityType: 'custom', localTime: '18:30', weekdays: [0, 2, 4] });
  assert.ok(reminder.ok && reminder.id);
  assert.equal(reminders.list(true).length, 1);
  assert.deepEqual(await reminders.setEnabled(reminder.id, false), { ok: true, changed: true });
  assert.equal(reminders.list(true).length, 0);
  const tasks = taskCommands(s.ctx);
  const created = await tasks.create({ title: 'First task', difficulty: 1, recurrence: everyDay });
  assert.ok(created.ok && created.id);
  const row = tasks.listForDay('2026-12-23')[0]!;
  await tasks.complete(row.id);
  const progression = progressionCommands(s.ctx);
  assert.deepEqual(await progression.evaluateAchievements(), { ok: true, changed: true });
  assert.deepEqual(await progression.evaluateAchievements(), { ok: true, changed: false });
  assert.ok(progressionQueries(s.ctx).achievements().some((a: any) => a.key === 'first_task' && a.unlockedAt));
});
