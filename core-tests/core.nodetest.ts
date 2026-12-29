import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, setup } from './helpers';
import { addDays, isLocalDate, localDateFor } from '../lib/core/core/dates';
import { MIGRATIONS, migrate } from '../lib/core/core/migrations';
import { routineCommands } from '../lib/core/features/routines/routines';
import { balance, DEFAULT_RULES } from '../lib/core/features/rewards/rewards';
import { consistency, daySummaries, streak } from '../lib/core/features/consistency/consistency';
import { importLegacy, ImportPlan } from '../lib/core/legacy/importer';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

async function withRoutine() {
  const s = setup();
  const commands = routineCommands(s.ctx);
  const created = await commands.create({ title: 'Make bed', difficulty: 1, weekdays: EVERY_DAY });
  assert.ok(created.ok);
  daySummaries(s.ctx, '2026-12-23', '2026-12-23');
  return { ...s, commands, routineId: created.id!, todayId: `${created.id}:2026-12-23` };
}
const count = (s: { ctx: ReturnType<typeof setup>['ctx'] }, table: string) =>
  s.ctx.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;

test('dates: day boundary and validation', () => {
  assert.equal(localDateFor(new Date('2026-12-23T01:59:00Z'), 'Africa/Harare', 4), '2026-12-22');
  assert.equal(localDateFor(new Date('2026-12-23T02:00:00Z'), 'Africa/Harare', 4), '2026-12-23');
  assert.equal(isLocalDate('2026-02-30'), false);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('double completion pays once', async () => {
  const s = await withRoutine();
  const results = await Promise.all([s.commands.complete(s.todayId), s.commands.complete(s.todayId)]);
  assert.deepEqual(results.map((r) => r.ok && r.changed), [true, false]);
  assert.equal(balance(s.ctx.db, 'xp'), 10);
  assert.equal(balance(s.ctx.db, 'time_minutes'), 5);
  assert.equal(count(s, 'ledger_entry'), 2);
});

test('undo and redo leaves one reward', async () => {
  const s = await withRoutine();
  for (let i = 0; i < 3; i++) {
    await s.commands.complete(s.todayId);
    await s.commands.undo(s.todayId);
  }
  assert.equal(balance(s.ctx.db, 'xp'), 0);
  await s.commands.complete(s.todayId);
  assert.equal(balance(s.ctx.db, 'xp'), 10);
});

test('undo reverses the amount paid, not the current rule', async () => {
  const s = await withRoutine();
  await s.commands.complete(s.todayId);
  const changed = { ...DEFAULT_RULES, version: 2, award: { ...DEFAULT_RULES.award, 1: { xp: 99, time_minutes: 99 } } };
  await routineCommands(s.ctx, changed).undo(s.todayId);
  assert.equal(balance(s.ctx.db, 'xp'), 0);
});

test('a failure mid-transaction writes nothing', async () => {
  const s = await withRoutine();
  s.ctx.db.exec(`CREATE TRIGGER boom BEFORE INSERT ON ledger_entry
    WHEN NEW.currency = 'time_minutes' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
  const events = count(s, 'domain_event');
  assert.deepEqual(await s.commands.complete(s.todayId), { ok: false, error: 'storage' });
  assert.equal(count(s, 'domain_event'), events);
  assert.equal(count(s, 'ledger_entry'), 0);
  assert.equal(daySummaries(s.ctx, '2026-12-23', '2026-12-23')[0]!.pending, 1);
});

test('data survives closing and reopening the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ascend-'));
  const path = join(dir, 'a.db');
  try {
    const first = open(path);
    const s = setup(first.db);
    const commands = routineCommands(s.ctx);
    const r = await commands.create({ title: 'Read', difficulty: 2, weekdays: EVERY_DAY });
    assert.ok(r.ok);
    daySummaries(s.ctx, '2026-12-23', '2026-12-23');
    await commands.complete(`${r.id}:2026-12-23`);
    first.close();
    const again = open(path);
    const t = setup(again.db);
    assert.equal(balance(t.ctx.db, 'xp'), 20);
    assert.equal(daySummaries(t.ctx, '2026-12-23', '2026-12-23')[0]!.done, 1);
    again.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('changing time zone does not move past records', async () => {
  const s = await withRoutine();
  await s.commands.complete(s.todayId);
  s.time.zone = 'Pacific/Honolulu';
  const day = daySummaries(s.ctx, '2026-12-23', '2026-12-23')[0]!;
  assert.equal(day.date, '2026-12-23');
  assert.equal(day.done, 1);
});

test('invalid input is rejected and writes nothing', async () => {
  const s = setup();
  const commands = routineCommands(s.ctx);
  for (const bad of [
    { title: '  ', difficulty: 1 as const, weekdays: [0] },
    { title: 'x', difficulty: 4 as never, weekdays: [0] },
    { title: 'x', difficulty: 1 as const, weekdays: [] },
    { title: 'x', difficulty: 1 as const, weekdays: [7] },
  ]) assert.deepEqual(await commands.create(bad), { ok: false, error: 'invalid' });
  assert.equal(count(s, 'routine'), 0);
  assert.deepEqual(await commands.complete('nope'), { ok: false, error: 'not_found' });
});

test('old days cannot be completed for rewards', async () => {
  const s = await withRoutine();
  s.time.iso = '2026-12-26T10:00:00Z';
  assert.deepEqual(await s.commands.complete(s.todayId), { ok: false, error: 'invalid' });
  assert.equal(balance(s.ctx.db, 'xp'), 0);
});

test('excused days neither break nor extend a streak', async () => {
  const s = await withRoutine();
  await s.commands.complete(s.todayId);
  s.time.iso = '2026-12-24T10:00:00Z';
  daySummaries(s.ctx, '2026-12-24', '2026-12-24');
  await s.commands.excuse(`${s.routineId}:2026-12-24`, 'Travelling');
  s.time.iso = '2026-12-25T10:00:00Z';
  daySummaries(s.ctx, '2026-12-25', '2026-12-25');
  await s.commands.complete(`${s.routineId}:2026-12-25`);
  assert.equal(streak(s.ctx), 2);
  assert.equal(consistency(s.ctx), 1);
});

test('days the app was never opened count as missed', async () => {
  const s = await withRoutine();
  await s.commands.complete(s.todayId);
  s.time.iso = '2026-12-27T10:00:00Z';
  assert.equal(consistency(s.ctx), 1 / 4);
  assert.equal(streak(s.ctx), 0);
});

test('rescheduling and archiving keep history', async () => {
  const s = await withRoutine();
  s.time.iso = '2026-12-25T10:00:00Z';
  await s.commands.reschedule(s.routineId, [0]); // Mondays only, from Friday 25th
  s.time.iso = '2026-12-29T10:00:00Z';
  const dates = () => daySummaries(s.ctx, '2026-12-23', '2026-12-29').map((d) => d.date);
  assert.deepEqual(dates(), ['2026-12-23', '2026-12-24', '2026-12-28']);
  await s.commands.archive(s.routineId);
  s.time.iso = '2027-01-05T10:00:00Z';
  assert.deepEqual(daySummaries(s.ctx, '2026-12-23', '2027-01-05').map((d) => d.date), dates());
});

test('upgrading from version 1 keeps data; a newer database is refused', () => {
  const { db } = open();
  migrate(db, MIGRATIONS.slice(0, 1));
  db.run(`INSERT INTO routine(id, title, difficulty) VALUES ('a', 'Old', 1)`);
  migrate(db);
  assert.equal(db.first<{ title: string }>('SELECT title FROM routine')!.title, 'Old');
  assert.throws(() => migrate(db, MIGRATIONS.slice(0, 1)), /newer/);
});

const plan: ImportPlan = {
  routines: [{ title: 'Shower', difficulty: 1, weekdays: EVERY_DAY }],
  balances: { xp: 120, time_minutes: 30 },
};
const source = { readRaw: async () => ({ anyKey: '{"stored":true}' }) };

test('import runs once, even when started twice at the same time', async () => {
  const s = setup();
  const results = await Promise.all([
    importLegacy(s.ctx, source, () => plan),
    importLegacy(s.ctx, source, () => plan),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['already_imported', 'imported']);
  assert.equal(count(s, 'routine'), 1);
  assert.equal(balance(s.ctx.db, 'xp'), 120);
});

test('a bad import keeps the raw copy, writes nothing else, and can be retried', async () => {
  const s = setup();
  const bad: ImportPlan = { ...plan, balances: { xp: 120, time_minutes: -1 } };
  assert.equal((await importLegacy(s.ctx, source, () => bad)).status, 'failed');
  assert.equal((await importLegacy(s.ctx, source, () => { throw new Error('corrupt'); })).status, 'failed');
  assert.equal(count(s, 'legacy_backup'), 1);
  assert.equal(count(s, 'routine') + count(s, 'ledger_entry') + count(s, 'meta'), 0);
  assert.equal((await importLegacy(s.ctx, source, () => plan)).status, 'imported');
});

test('large history: month view stays fast on this machine', async (t) => {
  const s = setup();
  const commands = routineCommands(s.ctx);
  for (let i = 0; i < 28; i++) await commands.create({ title: `R${i}`, difficulty: 1, weekdays: EVERY_DAY });
  s.time.iso = '2027-12-23T10:00:00Z';
  daySummaries(s.ctx, '2026-12-23', '2027-12-23');
  assert.ok(count(s, 'occurrence') > 10_000);
  const start = performance.now();
  assert.equal(daySummaries(s.ctx, '2027-12-01', '2027-12-31').length, 23);
  const ms = performance.now() - start;
  t.diagnostic(`month view: ${ms.toFixed(1)} ms`);
  assert.ok(ms < 500);
});
