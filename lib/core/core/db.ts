export type SqlValue = string | number | null;

/** The only storage surface features may use. */
export interface Db {
  exec(sql: string): void;
  run(sql: string, params?: SqlValue[]): { changes: number };
  all<T>(sql: string, params?: SqlValue[]): T[];
  first<T>(sql: string, params?: SqlValue[]): T | null;
  /** All or nothing. Must not be nested. */
  transaction<T>(work: () => T): T;
}

/** The subset of expo-sqlite's synchronous SQLiteDatabase that ASCEND needs. */
export interface ExpoLikeDb {
  execSync(sql: string): void;
  runSync(sql: string, params: SqlValue[]): { changes: number };
  getAllSync(sql: string, params: SqlValue[]): unknown[];
  getFirstSync(sql: string, params: SqlValue[]): unknown;
  withTransactionSync(work: () => void): void;
}

export function fromExpo(db: ExpoLikeDb): Db {
  db.execSync('PRAGMA foreign_keys = ON');
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, p = []) => db.runSync(sql, p),
    all: <T>(sql: string, p: SqlValue[] = []) => db.getAllSync(sql, p) as T[],
    first: <T>(sql: string, p: SqlValue[] = []) => (db.getFirstSync(sql, p) ?? null) as T | null,
    transaction: <T>(work: () => T): T => {
      let result!: T;
      db.withTransactionSync(() => { result = work(); });
      return result;
    },
  };
}
