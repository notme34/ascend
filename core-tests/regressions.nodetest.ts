import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers';
import {
  taskCommands, goalCommands, goalQueries, screenTimeCommands, progressionCommands, progressionQueries,
  recoveryCommands, automationCommands, privacyCommands, privacyQueries, scenarioCommands, validateScenario,
  organizerCommands, organizerQueries, buildDailyPlan, assistantCommands, assistantService, appendEvent, balance,
} from '../lib/core';

const daily = { kind: 'daily' as const, startDate: '2026-12-23' };
const id = (r: { ok: boolean; id?: string }) => { assert.ok(r.ok && r.id); return r.id!; };

test('rescheduling a task keeps today actionable', async () => {
  const { ctx } = setup(); const t = taskCommands(ctx);
  const task = id(await t.create({ title: 'Read', difficulty: 1, recurrence: daily }));
  t.listForDay();
  await t.reschedule(task, { kind: 'daily', startDate: '2026-12-23' });
  assert.equal(t.listForDay()[0]!.status, 'pending');
});

test('a dependency is checked against today, even before the day list was opened for the prerequisite', async () => {
  const { ctx, time } = setup(); const t = taskCommands(ctx);
  const a = id(await t.create({ title: 'A', difficulty: 1, recurrence: daily }));
  await t.complete(t.listForDay()[0]!.id);
  const b = id(await t.create({ title: 'B', difficulty: 1, recurrence: daily }));
  await t.addDependency(b, a);
  time.iso = '2026-12-24T10:00:00Z';
  ctx.db.run(`INSERT INTO task_occurrence(id,task_id,due_date,title_snapshot,difficulty_snapshot,priority_snapshot) VALUES (?,?,?,?,1,2)`,
    [`${b}:2026-12-24`, b, '2026-12-24', 'B']);
  assert.deepEqual(await t.complete(`${b}:2026-12-24`), { ok: false, error: 'blocked' });
});

test('archiving a prerequisite does not block the dependent task forever', async () => {
  const { ctx } = setup(); const t = taskCommands(ctx);
  const a = id(await t.create({ title: 'A', difficulty: 1, recurrence: daily }));
  const b = id(await t.create({ title: 'B', difficulty: 1, recurrence: daily }));
  await t.addDependency(b, a); t.listForDay(); await t.archive(a);
  assert.equal((await t.complete(`${b}:2026-12-23`)).ok, true);
});

test('cancelled and excused occurrences do not count against linked goal progress', async () => {
  const { ctx } = setup(); const t = taskCommands(ctx); const g = goalCommands(ctx);
  const goal = id(await g.create({ title: 'G' }));
  const a = id(await t.create({ title: 'A', difficulty: 1, recurrence: daily }));
  await g.linkItem(goal, 'task', a);
  await t.complete(t.listForDay()[0]!.id);
  ctx.db.run(`INSERT INTO task_occurrence(id,task_id,due_date,title_snapshot,difficulty_snapshot,priority_snapshot,status) VALUES ('x',?,'2026-12-20','A',1,2,'cancelled')`, [a]);
  await g.syncLinkedProgress(goal);
  assert.equal((goalQueries(ctx).list('completed')[0] as { progress: number }).progress, 100);
});

test('completing a milestone twice records it once, and cancelled milestones stay cancelled', async () => {
  const { ctx } = setup(); const g = goalCommands(ctx);
  const p = id(await g.createProject('P')); const m = id(await g.addMilestone(p, 'M'));
  await g.completeMilestone(m);
  assert.deepEqual(await g.completeMilestone(m), { ok: true, changed: false, id: m });
  ctx.db.run(`UPDATE project_milestone SET status='cancelled' WHERE id=?`, [m]);
  assert.deepEqual(await g.completeMilestone(m), { ok: false, error: 'invalid' });
});

test('many short app sessions are charged by total time, not one minute each', async () => {
  const { ctx } = setup();
  ctx.db.run(`INSERT INTO ledger_entry(dedupe_key,event_seq,source_id,currency,amount,rule_version) VALUES ('seed',?,'seed','time_minutes',10,1)`,
    [appendEvent(ctx, 'test.seed', 'seed')]);
  const s = screenTimeCommands(ctx);
  for (let i = 0; i < 6; i++) {
    await s.recordUsage({ sessionId: `s${i}`, packageName: 'com.a.b', startedAt: `2026-12-23T10:0${i}:00Z`,
      endedAt: `2026-12-23T10:0${i}:10Z`, durationSeconds: 10, source: 'usage_stats' });
  }
  assert.equal(balance(ctx.db, 'time_minutes'), 9);
  assert.deepEqual(await s.recordUsage({ sessionId: 'bad', packageName: 'com.a.b', startedAt: '2026-12-23T11:00:00Z',
    endedAt: '2026-12-23T11:00:10Z', durationSeconds: 3600, source: 'usage_stats' }), { ok: false, error: 'invalid' });
});

test('achievements cannot be farmed by completing and undoing one task', async () => {
  const { ctx } = setup(); const t = taskCommands(ctx);
  await t.create({ title: 'A', difficulty: 1, recurrence: daily });
  const occ = t.listForDay()[0]!.id;
  for (let i = 0; i < 26; i++) { await t.complete(occ); await t.undo(occ); }
  await t.complete(occ);
  await progressionCommands(ctx).evaluateAchievements();
  const rows = progressionQueries(ctx).achievements() as Array<{ key: string; unlockedAt: string | null }>;
  assert.equal(rows.find((r) => r.key === 'tasks_25')!.unlockedAt, null);
});

test('a second check-in keeps the values not supplied again', async () => {
  const { ctx } = setup(); const r = recoveryCommands(ctx);
  await r.saveCheckIn({ energy: 2, sleepMinutes: 400, note: 'tired' });
  await r.saveCheckIn({ mood: 4 });
  assert.deepEqual({ ...r.latestCheckIn() }, { date: '2026-12-23', energy: 2, mood: 4, sleepMinutes: 400, note: 'tired' });
});

test('a throwing executor or undo handler leaves a recorded, recoverable state', async () => {
  const { ctx } = setup(); const a = automationCommands(ctx);
  const rule = id(await a.createRule({ title: 'r', triggerEvent: 'goal.created', action: { type: 'suggest_plan_change', description: 'd' } }));
  await a.enableRule(rule, true);
  await a.evaluateEvent(appendEvent(ctx, 'goal.created', 'g'));
  const run = ctx.db.first<{ id: string }>('SELECT id FROM automation_run')!.id;
  const out = await a.approveRun(run, true, { execute: async () => { throw new Error('boom'); } });
  assert.equal(out.ok, false);
  assert.equal(ctx.db.first<{ status: string }>('SELECT status FROM automation_run')!.status, 'failed');
  const p = privacyCommands(ctx);
  const u = id(await p.createUndoEntry({ actionType: 'x', aggregateId: 'y', before: 1, after: 2 }));
  assert.equal((await p.undo(u, [{ type: 'x', compensate: async () => { throw new Error('boom'); } }])).ok, false);
  assert.equal(ctx.db.first<{ status: string }>('SELECT status FROM undo_action')!.status, 'ready');
});

test('export manifest reports the real schema version', () => {
  const { ctx } = setup();
  assert.equal(privacyQueries(ctx).dataExportManifest().schemaVersion,
    ctx.db.first<{ user_version: number }>('PRAGMA user_version')!.user_version);
});

test('locked overlap is found even with an unlocked item between', () => {
  const item = (title: string, startMinute: number, durationMinutes: number, locked: boolean) =>
    ({ sourceType: 'task', title, startMinute, durationMinutes, priority: 1, locked });
  assert.deepEqual(validateScenario([item('A', 0, 100, true), item('B', 10, 10, false), item('C', 30, 10, true)]),
    ['Locked items overlap: A / C']);
  void scenarioCommands;
});

test('29 February birthdays and month-end events are not silently skipped', async () => {
  const { ctx } = setup(); const o = organizerCommands(ctx);
  await o.addBirthdayReminder({ displayName: 'Leap', month: 2, day: 29 });
  assert.equal(organizerQueries(ctx).upcomingBirthdays('2027-02-01', 40)[0]!.birthdayOn, '2027-02-28');
  await o.createEvent({ title: 'Rent', type: 'deadline', date: '2027-01-31', startMinute: 0, recurrence: 'monthly' });
  assert.equal(organizerQueries(ctx).eventsBetween('2027-02-01', '2027-02-28')[0]!.occursOn, '2027-02-28');
});

test('planner respects blocks that cross the window edge or overlap each other', () => {
  const plan = buildDailyPlan([{ id: 'a', title: 'A', durationMinutes: 30, priority: 2 }],
    { startMinute: 540, endMinute: 720 }, [{ startMinute: 480, endMinute: 600 }, { startMinute: 570, endMinute: 630 }]);
  assert.equal(plan.scheduled[0]!.startMinute, 630);
});

test('the on-device model also sees memories the user allows online', async () => {
  const { ctx } = setup();
  await assistantCommands(ctx).saveMemory({ key: 'k', kind: 'preference', content: 'short answers', approved: true, consentScope: 'online_allowed' });
  let seen: string[] = [];
  await assistantService(ctx, { local: { mode: 'on_device', isAvailable: async () => true,
    generate: async (r) => { seen = r.context.map((c) => c.type); return { text: 'ok' }; } } })
    .respond({ task: 'general', userMessage: 'hi' });
  assert.ok(seen.includes('approved_memory'));
});
