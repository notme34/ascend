import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers';
import { createBridge } from '../lib/ascend-bridge';
import { initialState, addMission, cloneInitial, completeRoutine, toggleMission } from '../lib/ascend-domain';
import type { Context } from '../lib/core/core/events';

function make(legacy: string | null, db = open().db) {
  const time = { iso: '2026-12-29T10:00:00Z' };
  let n = 0;
  const ctx: Context = { db, dayStartHour: 4, newId: () => `id${++n}-${Math.random()}`,
    clock: { now: () => new Date(time.iso), timeZone: () => 'Africa/Harare' } };
  return { bridge: createBridge(ctx, legacy), ctx, time };
}
const pick = (s: { routines: any[]; missions: any[] }) => ({
  routines: s.routines.map((r) => [r.title, r.time, r.category, r.status]),
  missions: s.missions.map((m) => [m.title, m.tag, m.priority, m.done]),
});

test('records saved by the AsyncStorage app arrive unchanged', () => {
  let old = completeRoutine(cloneInitial(), 'space');
  old = addMission(old, 'Newest mission', 'm9');
  old = { ...old, context: 'travel', moduleStats: { ...old.moduleStats, pagesRead: 30 } };
  const { bridge, ctx } = make(JSON.stringify(old));
  const now = bridge.snapshot();
  assert.deepEqual(pick(now), pick(old));
  assert.equal(now.xp, old.xp);
  assert.equal(now.credits, old.credits);
  assert.equal(now.context, 'travel');
  assert.equal(now.moduleStats.pagesRead, 30);
  assert.equal(ctx.db.first<{ value: string }>('SELECT value FROM legacy_backup')!.value, JSON.stringify(old));
});

test('importing happens once', () => {
  const raw = JSON.stringify(cloneInitial());
  const { ctx } = make(raw);
  const again = createBridge(ctx, raw).snapshot();
  assert.equal(again.routines.length, 4);
  assert.equal(again.xp, initialState.xp);
});

test('a fresh install has starter routines and no invented points or missions', () => {
  const s = make(null).bridge.snapshot();
  assert.equal(s.routines.length, 4);
  assert.ok(s.routines.every((r) => r.status === 'pending'));
  assert.deepEqual([s.xp, s.credits, s.missions.length], [0, 0, 0]);
});

test('unreadable saved data fails without marking the import done, and keeps a copy', () => {
  const { db } = open();
  assert.throws(() => make('{broken', db));
  assert.equal(db.first('SELECT 1 AS x FROM meta WHERE key=\'app.initialised\''), null);
  assert.equal(db.first<{ value: string }>('SELECT value FROM legacy_backup')!.value, '{broken');
});

test('actions pay what the app paid before', async () => {
  const { bridge } = make(null);
  await bridge.completeRoutine(bridge.snapshot().routines[0]!.id);
  assert.deepEqual([bridge.snapshot().xp, bridge.snapshot().credits], [20, 5]);
  await bridge.addMission('Call');
  await bridge.toggleMission(bridge.snapshot().missions[0]!.id);
  assert.deepEqual([bridge.snapshot().xp, bridge.snapshot().credits], [50, 13]);
  bridge.recordModuleEvent('meals', 1, 'Food journal entry');
  assert.deepEqual([bridge.snapshot().xp, bridge.snapshot().credits, bridge.snapshot().moduleStats.meals], [60, 15, 1]);
  await bridge.toggleMission(bridge.snapshot().missions[0]!.id);
  assert.deepEqual([bridge.snapshot().xp, bridge.snapshot().credits], [30, 7]);
});

test('routines reset each day and unfinished missions carry over', async () => {
  const { bridge, time } = make(null);
  await bridge.addMission('Dentist');
  await bridge.completeRoutine(bridge.snapshot().routines[0]!.id);
  time.iso = '2027-01-05T10:00:00Z';
  assert.ok(bridge.snapshot().routines.every((r) => r.status === 'pending'));
  const mission = bridge.snapshot().missions[0]!;
  assert.equal((await bridge.toggleMission(mission.id)).ok, true);
  assert.equal(bridge.snapshot().missions[0]!.done, true);
  time.iso = '2027-01-06T10:00:00Z';
  assert.equal(bridge.snapshot().missions[0]!.done, true);
});

test('a mission already rewarded before the move is not rewarded again', async () => {
  const old = toggleMission(cloneInitial(), 'm1');
  const { bridge } = make(JSON.stringify(old));
  const id = bridge.snapshot().missions.find((m) => m.title.startsWith('Read'))!.id;
  await bridge.toggleMission(id);
  await bridge.toggleMission(id);
  assert.equal(bridge.snapshot().xp, old.xp);
});
