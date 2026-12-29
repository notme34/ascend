import test from 'node:test';
import assert from 'node:assert/strict';
import { open, setup } from './helpers';
import { MIGRATIONS, migrate } from '../lib/core/core/migrations';
import { routineCommands } from '../lib/core/features/routines/routines';
import { dayList, lowDayCommands } from '../lib/core/features/routines/day';
import { balance, DEFAULT_RULES } from '../lib/core/features/rewards/rewards';
import { customRewardCommands } from '../lib/core/features/rewards/custom';
import { consistency } from '../lib/core/features/consistency/consistency';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

async function withRoutines(n: number, rules = DEFAULT_RULES) {
  const s = setup();
  const commands = routineCommands(s.ctx, rules);
  for (let i = 0; i < n; i++) await commands.create({ title: `R${i}`, difficulty: 3, weekdays: EVERY_DAY });
  return { ...s, commands, items: dayList(s.ctx) };
}

test('daily cap limits minutes, not XP, and undo reverses what was paid', async () => {
  const s = await withRoutines(3, { ...DEFAULT_RULES, dailyMinuteCap: 20 });
  for (const item of s.items) await s.commands.complete(item.id);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 20); // 15 + 5 + 0
  assert.equal(balance(s.ctx.db, 'xp'), 105);
  await s.commands.undo(s.items[2]!.id);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 20);
  await s.commands.undo(s.items[0]!.id);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 5);
  await s.commands.complete(s.items[0]!.id);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 20);
});

test('low day excuses non-essentials and can be turned off', async () => {
  const s = await withRoutines(4);
  const low = lowDayCommands(s.ctx);
  assert.deepEqual(await low.start(), { ok: true, changed: true });
  await low.end(); // A Low Day is allowed even when no routine is marked essential.
  await low.setEssential(s.items[0]!.routineId, true);
  await s.commands.excuse(s.items[1]!.id, 'Ill');
  await low.start();
  assert.deepEqual(dayList(s.ctx).map((i) => i.status), ['pending', 'excused', 'excused', 'excused']);
  await s.commands.complete(s.items[0]!.id);
  assert.equal(consistency(s.ctx), 1);
  await low.end();
  const after = Object.fromEntries(dayList(s.ctx).map((i) => [i.title, i.status]));
  assert.deepEqual(after, { R0: 'done', R1: 'excused', R2: 'pending', R3: 'pending' });
});

test('no more than three essentials', async () => {
  const s = await withRoutines(4);
  const low = lowDayCommands(s.ctx);
  for (const i of s.items.slice(0, 3)) await low.setEssential(i.routineId, true);
  assert.deepEqual(await low.setEssential(s.items[3]!.routineId, true), { ok: false, error: 'invalid' });
});

test('own rewards: no overspending, double charge or double refund', async () => {
  const s = await withRoutines(2);
  const rewards = customRewardCommands(s.ctx);
  const film = await rewards.create('Film night', 20);
  assert.ok(film.ok);
  assert.deepEqual(await rewards.redeem(film.id!, 'a'), { ok: false, error: 'insufficient' });
  for (const item of s.items) await s.commands.complete(item.id);
  await rewards.redeem(film.id!, 'a');
  await rewards.redeem(film.id!, 'a');
  assert.equal(balance(s.ctx.db, 'time_minutes'), 10);
  await rewards.refund('a');
  await rewards.refund('a');
  assert.equal(balance(s.ctx.db, 'time_minutes'), 30);
});

test('upgrade from version 2 keeps routines', () => {
  const { db } = open();
  migrate(db, MIGRATIONS.slice(0, 2));
  db.run(`INSERT INTO routine(id, title, difficulty) VALUES ('a', 'Old', 1)`);
  migrate(db);
  assert.deepEqual({ ...db.first('SELECT title, essential FROM routine') as object }, { title: 'Old', essential: 0 });
});
