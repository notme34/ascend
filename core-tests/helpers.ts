import { DatabaseSync } from 'node:sqlite';
import { Db, ExpoLikeDb, fromExpo } from '../lib/core/core/db';
import { migrate } from '../lib/core/core/migrations';
import { Context } from '../lib/core/core/events';

/** Real SQLite behind the same shape expo-sqlite exposes, so the production adapter is exercised. */
export function open(path = ':memory:'): { db: Db; close(): void } {
  const raw = new DatabaseSync(path);
  const expo: ExpoLikeDb = {
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, p) => ({ changes: Number(raw.prepare(sql).run(...p).changes) }),
    getAllSync: (sql, p) => raw.prepare(sql).all(...p),
    getFirstSync: (sql, p) => raw.prepare(sql).get(...p) ?? null,
    withTransactionSync: (work) => {
      raw.exec('BEGIN');
      try { work(); raw.exec('COMMIT'); } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
  return { db: fromExpo(expo), close: () => raw.close() };
}

export function setup(db: Db = open().db, iso = '2026-12-23T10:00:00Z') {
  migrate(db);
  const time = { iso, zone: 'Africa/Harare' };
  let n = 0;
  const ctx: Context = {
    db, dayStartHour: 4,
    newId: () => `r${++n}-${Math.random().toString(36).slice(2, 8)}`,
    clock: { now: () => new Date(time.iso), timeZone: () => time.zone },
  };
  return { ctx, time };
}
