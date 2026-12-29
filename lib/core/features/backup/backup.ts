import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';
import type { SqlValue } from '../../core/db';
import { sha256 } from '../../core/sha256';

export const BACKUP_FORMAT = 1;
/** Rebuildable or re-downloadable data is left out. */
const DERIVED = new Set(['search_document', 'external_cache']);

export interface BackupFile {
  format: number;
  schemaVersion: number;
  createdAt: string;
  checksum: string;
  tables: Record<string, Array<Record<string, SqlValue>>>;
}

export type BackupCheck =
  | { ok: true; backup: BackupFile; rows: number }
  | { ok: false; reason: 'not_json' | 'unknown_format' | 'newer_schema' | 'damaged' | 'unknown_table' };

const userTables = (ctx: Context) => ctx.db.all<{ name: string }>(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
).map((r) => r.name).filter((name) => !DERIVED.has(name));
const schemaVersion = (ctx: Context) => ctx.db.first<{ user_version: number }>('PRAGMA user_version')!.user_version;
const digest = (b: Omit<BackupFile, 'checksum'>) =>
  sha256(JSON.stringify([b.format, b.schemaVersion, b.createdAt, b.tables]));

/**
 * The text returned is NOT encrypted. It holds journals, finances and wellbeing notes,
 * so the host app must encrypt it before it leaves private storage.
 */
export function createBackup(ctx: Context): string {
  return ctx.db.transaction(() => {
    const body = {
      format: BACKUP_FORMAT,
      schemaVersion: schemaVersion(ctx),
      createdAt: ctx.clock.now().toISOString(),
      tables: Object.fromEntries(userTables(ctx).map((t) => [t, ctx.db.all<Record<string, SqlValue>>(`SELECT * FROM "${t}"`)])),
    };
    return JSON.stringify({ ...body, checksum: digest(body) });
  });
}

/** Reads and validates a backup without changing anything. Use it for the restore preview. */
export function checkBackup(ctx: Context, text: string): BackupCheck {
  let b: BackupFile;
  try { b = JSON.parse(text) as BackupFile; } catch { return { ok: false, reason: 'not_json' }; }
  if (!b || b.format !== BACKUP_FORMAT || !Number.isInteger(b.schemaVersion) || typeof b.tables !== 'object' || !b.tables) {
    return { ok: false, reason: 'unknown_format' };
  }
  if (b.schemaVersion > schemaVersion(ctx)) return { ok: false, reason: 'newer_schema' };
  if (digest(b) !== b.checksum) return { ok: false, reason: 'damaged' };
  const known = new Set(userTables(ctx));
  let rows = 0;
  for (const [table, list] of Object.entries(b.tables)) {
    if (!known.has(table) || !Array.isArray(list)) return { ok: false, reason: 'unknown_table' };
    const columns = new Set(ctx.db.all<{ name: string }>(`PRAGMA table_info("${table}")`).map((c) => c.name));
    if (list.some((row) => !row || typeof row !== 'object' || Object.keys(row).length === 0 ||
        Object.keys(row).some((c) => !columns.has(c)))) return { ok: false, reason: 'unknown_table' };
    rows += list.length;
  }
  return { ok: true, backup: b, rows };
}

/** Replaces all current data with the backup, or changes nothing. Ask the user before calling. */
export function restoreBackup(ctx: Context, text: string): Promise<CommandResult> {
  const check = checkBackup(ctx, text);
  if (!check.ok) return Promise.resolve({ ok: false, error: 'invalid' });
  const { db } = ctx;
  return runCommand(db, () => {
    db.exec('PRAGMA defer_foreign_keys = ON');
    for (const table of [...userTables(ctx), ...DERIVED]) db.run(`DELETE FROM "${table}"`);
    for (const [table, rows] of Object.entries(check.backup.tables)) {
      for (const row of rows) {
        const columns = Object.keys(row);
        db.run(`INSERT INTO "${table}"(${columns.map((c) => `"${c}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
          columns.map((c) => row[c]!));
      }
    }
    // The search index is derived from events, so make it rebuild on next use.
    db.run("DELETE FROM meta WHERE key='search:last_seq'");
    appendEvent(ctx, 'system.backup_restored', 'database', { createdAt: check.backup.createdAt, rows: check.rows });
    return { ok: true, changed: true };
  });
}
