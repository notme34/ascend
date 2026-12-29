import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open, setup } from './helpers';
import {
  MIGRATIONS, migrate, sha256, createBackup, checkBackup, restoreBackup, upcomingReminders, lowDayFlow,
  applyScenario, todayView, taskCommands, routineCommands, reminderCommands, scenarioCommands, knowledgeCommands,
  goalCommands, financeCommands, searchQueries, balance,
} from '../lib/core';

const daily = { kind: 'daily' as const, startDate: '2026-12-23' };
const id = (r: { ok: boolean; id?: string }) => { assert.ok(r.ok && r.id); return r.id!; };

test('sha256 matches Node for empty, long and non-ASCII text', () => {
  for (const text of ['', 'abc', 'é ☂ 𝄞', 'x'.repeat(1000), 'y'.repeat(55), 'y'.repeat(56), 'y'.repeat(64)]) {
    assert.equal(sha256(text), createHash('sha256').update(text).digest('hex'));
  }
});

async function populate() {
  const s = setup();
  const t = taskCommands(s.ctx);
  const task = id(await t.create({ title: 'Back me up', difficulty: 2, recurrence: daily }));
  await t.addSubtask(task, 'step');
  await t.complete(t.listForDay()[0]!.id);
  await routineCommands(s.ctx).create({ title: 'Stretch', difficulty: 1, weekdays: [0, 1, 2, 3, 4, 5, 6] });
  const note = id(await knowledgeCommands(s.ctx).saveNote({ title: 'Journal', body: 'é ☂', type: 'journal' }));
  await knowledgeCommands(s.ctx).addTag(note, 'life');
  const goals = goalCommands(s.ctx);
  const goal = id(await goals.create({ title: 'Goal' }));
  await goals.linkItem(goal, 'task', task);
  await financeCommands(s.ctx).record({ kind: 'income', amountMinor: 100, currency: 'USD', category: 'x', occurredOn: '2026-12-23' });
  return s;
}

test('a backup restores into a fresh database with balances and history intact', async () => {
  const source = await populate();
  const text = createBackup(source.ctx);
  const target = setup();
  assert.equal((await restoreBackup(target.ctx, text)).ok, true);
  assert.equal(balance(target.ctx.db, 'xp'), 20);
  assert.equal(searchQueries(target.ctx).search('Journal').length, 1);
  for (const table of ['task', 'task_occurrence', 'ledger_entry', 'finance_transaction', 'note_tag', 'goal_item_link']) {
    assert.deepEqual(target.ctx.db.all(`SELECT * FROM ${table}`), source.ctx.db.all(`SELECT * FROM ${table}`), table);
  }
  assert.equal(target.ctx.db.all('PRAGMA foreign_key_check').length, 0);
});

test('a damaged, newer or broken backup changes nothing', async () => {
  const s = await populate();
  const text = createBackup(s.ctx);
  const count = () => s.ctx.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM domain_event')!.n;
  const before = count();
  assert.deepEqual(checkBackup(s.ctx, text.replace('Back me up', 'Back me uq')), { ok: false, reason: 'damaged' });
  assert.equal((await restoreBackup(s.ctx, '{')).ok, false);
  assert.deepEqual(checkBackup(s.ctx, JSON.stringify({ ...JSON.parse(text), schemaVersion: 99 })), { ok: false, reason: 'newer_schema' });
  // Valid checksum but a row that violates a constraint: the whole restore rolls back.
  const b = JSON.parse(text);
  b.tables.task_subtask[0].task_id = 'missing';
  b.checksum = sha256(JSON.stringify([b.format, b.schemaVersion, b.createdAt, b.tables]));
  assert.deepEqual(await restoreBackup(s.ctx, JSON.stringify(b)), { ok: false, error: 'storage' });
  assert.equal(count(), before);
  assert.equal(balance(s.ctx.db, 'xp'), 20);
});

test('every earlier schema version upgrades to the latest', () => {
  for (let v = 0; v <= MIGRATIONS.length; v++) {
    const { db, close } = open();
    migrate(db, MIGRATIONS.slice(0, v));
    migrate(db);
    assert.equal(db.first<{ user_version: number }>('PRAGMA user_version')!.user_version, MIGRATIONS.length, `from ${v}`);
    close();
  }
});

test('reminders skip finished items, respect quiet hours and never fire in the past', async () => {
  const { ctx } = setup(); // 12:00 in Harare
  const t = taskCommands(ctx);
  const task = id(await t.create({ title: 'T', difficulty: 1, recurrence: daily }));
  const r = reminderCommands(ctx);
  await r.create({ title: 'task', entityType: 'task', entityId: task, localTime: '18:00' });
  await r.create({ title: 'late', entityType: 'custom', localTime: '23:00', quietHoursStart: '22:00', quietHoursEnd: '07:00' });
  await r.create({ title: 'morning', entityType: 'custom', localTime: '08:00' });
  await r.create({ title: 'night', entityType: 'custom', localTime: '01:00' });
  const list = () => upcomingReminders(ctx, 1).map((x) => `${x.title} ${x.date} ${x.time}`);
  assert.deepEqual(list(), ['task 2026-12-23 18:00', 'night 2026-12-24 01:00', 'late 2026-12-24 07:00']);
  await t.complete(t.listForDay()[0]!.id);
  assert.ok(!list().some((x) => x.startsWith('task')));
});

test('low day changes only what was picked and restores only what is picked again', async () => {
  const { ctx } = setup();
  const t = taskCommands(ctx);
  await t.create({ title: 'Essential', difficulty: 1, essential: true, recurrence: daily });
  await t.create({ title: 'Optional', difficulty: 1, recurrence: daily });
  await routineCommands(ctx).create({ title: 'Routine', difficulty: 1, weekdays: [2] });
  const flow = lowDayFlow(ctx);
  const preview = flow.preview();
  assert.deepEqual(preview.map((i) => [i.title, i.suggested]), [['Essential', false], ['Optional', true], ['Routine', true]]);
  assert.equal(ctx.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM low_day_session')!.n, 0);
  await flow.apply(preview.filter((i) => i.suggested));
  assert.equal(flow.preview().length, 1);
  await flow.end([preview.find((i) => i.title === 'Routine')!]);
  const view = todayView(ctx);
  assert.equal(view.lowDay, false);
  assert.equal(view.routines[0]!.status, 'pending');
  assert.equal(view.tasks.find((x) => x.title === 'Optional')!.status, 'excused');
});

test('a low day choice that is not from today changes nothing', async () => {
  const { ctx } = setup();
  await taskCommands(ctx).create({ title: 'A', difficulty: 1, recurrence: daily });
  const flow = lowDayFlow(ctx);
  const [item] = flow.preview();
  assert.deepEqual(await flow.apply([item!, { kind: 'task_occurrence', id: 'nope' }]), { ok: false, error: 'invalid' });
  assert.equal(flow.preview().length, 1);
});

test('applying a scenario writes the plan once and keeps the old plan as moved', async () => {
  const { ctx } = setup();
  const c = scenarioCommands(ctx);
  const make = async (title: string) => {
    const s = id(await c.create(title, '2026-12-23'));
    await c.replaceItems(s, [{ sourceType: 'custom', title, startMinute: 600, durationMinutes: 30, priority: 2 }]);
    return s;
  };
  await applyScenario(ctx, await make('first'));
  const second = await make('second');
  await applyScenario(ctx, second);
  assert.deepEqual(await applyScenario(ctx, second), { ok: true, changed: false, id: second });
  assert.deepEqual(todayView(ctx).plan.map((p) => p.title), ['second']);
  assert.equal(ctx.db.first<{ n: number }>("SELECT COUNT(*) AS n FROM daily_plan_item WHERE status='moved'")!.n, 1);
});
