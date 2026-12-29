import { appendEvent, Context, runCommand, CommandResult } from '../../core/events';
import { balance } from '../rewards/rewards';

export type UsageSource = 'usage_stats' | 'manual' | 'import';
export type AccessDecision = 'not_restricted' | 'allowed' | 'blocked_no_credits';
export type FocusPolicyState = 'not_selected' | 'credits_available' | 'credits_exhausted';
const invalid: CommandResult = { ok: false, error: 'invalid' };

/** Persists Android-observed usage. Actual app blocking is performed by the Android adapter, not this TypeScript core. */
export function screenTimeCommands(ctx: Context) {
  const { db } = ctx;
  const focusPolicy = (packageName: string): FocusPolicyState => {
    const rule = db.first<{ enabled: number }>('SELECT enabled FROM app_restriction WHERE package_name=?', [packageName]);
    if (!rule?.enabled) return 'not_selected';
    return balance(db, 'time_minutes') > 0 ? 'credits_available' : 'credits_exhausted';
  };
  return {
    setRestriction: (packageName: string, displayName: string, enabled: boolean): Promise<CommandResult> => runCommand(db, () => {
      const pkg = packageName.trim();
      const name = displayName.trim();
      if (!/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(pkg) || !name || name.length > 120) return invalid;
      const current = db.first<{ display_name: string; enabled: number }>(
        'SELECT display_name,enabled FROM app_restriction WHERE package_name=?', [pkg],
      );
      if (current && current.display_name === name && current.enabled === Number(enabled)) {
        return { ok: true, changed: false, id: pkg };
      }
      db.run(
        `INSERT INTO app_restriction(package_name,display_name,enabled) VALUES (?,?,?)
         ON CONFLICT(package_name) DO UPDATE SET display_name=excluded.display_name,enabled=excluded.enabled`,
        [pkg, name, Number(enabled)],
      );
      appendEvent(ctx, 'screen_time.restriction_updated', pkg, { enabled });
      return { ok: true, changed: true, id: pkg };
    }),

    /** User-facing, self-managed focus policy. It does not imply operating-system enforcement. */
    focusPolicy,

    /** @deprecated Compatibility mapping for earlier core callers; never use this as proof of OS-level blocking. */
    accessDecision: (packageName: string): AccessDecision => {
      const state = focusPolicy(packageName);
      if (state === 'not_selected') return 'not_restricted';
      return state === 'credits_available' ? 'allowed' : 'blocked_no_credits';
    },

    availableMinutes: () => Math.max(0, balance(db, 'time_minutes')),

    recordUsage: (input: { sessionId: string; packageName: string; startedAt: string; endedAt: string; durationSeconds: number; source: UsageSource }): Promise<CommandResult> => runCommand(db, () => {
      const id = input.sessionId.trim();
      const pkg = input.packageName.trim();
      const start = Date.parse(input.startedAt);
      const end = Date.parse(input.endedAt);
      if (!id || id.length > 160 || !/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(pkg) || !Number.isFinite(start) || !Number.isFinite(end) ||
          end < start || input.durationSeconds > (end - start) / 1000 + 1 || !Number.isInteger(input.durationSeconds) || input.durationSeconds < 0 ||
          !['usage_stats','manual','import'].includes(input.source)) return invalid;
      const previous = db.first<{ package_name: string; started_at: string; ended_at: string; duration_seconds: number; source: string }>(
        'SELECT package_name,started_at,ended_at,duration_seconds,source FROM app_usage_session WHERE id=?', [id],
      );
      if (previous) {
        const isSame = previous.package_name === pkg && previous.started_at === new Date(start).toISOString() &&
          previous.ended_at === new Date(end).toISOString() && previous.duration_seconds === input.durationSeconds &&
          previous.source === input.source;
        return isSame ? { ok: true, changed: false, id } : invalid;
      }
      // Seconds short of a minute carry to the next session, so fragmented usage is not rounded up each time.
      const carried = Number(db.first<{ value: string }>("SELECT value FROM meta WHERE key='screen_time:carry_seconds'")?.value ?? 0);
      const total = carried + input.durationSeconds;
      const minutesDue = Math.floor(total / 60);
      const available = Math.max(0, balance(db, 'time_minutes'));
      const charged = Math.min(minutesDue, available);
      const unchargedSeconds = (minutesDue - charged) * 60;
      db.run("INSERT INTO meta(key,value) VALUES ('screen_time:carry_seconds',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [String(total % 60)]);
      db.run(
        `INSERT INTO app_usage_session(id,package_name,started_at,ended_at,duration_seconds,charged_minutes,uncharged_seconds,source,reconciled_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [id, pkg, new Date(start).toISOString(), new Date(end).toISOString(), input.durationSeconds,
          charged, unchargedSeconds, input.source, ctx.clock.now().toISOString()],
      );
      const seq = appendEvent(ctx, 'screen_time.usage_recorded', id,
        { packageName: pkg, durationSeconds: input.durationSeconds, chargedMinutes: charged, unchargedSeconds });
      if (charged > 0) {
        db.run(
          `INSERT INTO ledger_entry(dedupe_key,event_seq,source_id,currency,amount,rule_version)
           VALUES (?,?,?,'time_minutes',?,1)`,
          [`usage:${id}:charge`, seq, id, -charged],
        );
      }
      return { ok: true, changed: true, id };
    }),

    todayUsage: (fromIso: string) => db.all(
      `SELECT package_name AS packageName,SUM(duration_seconds) AS seconds,
              SUM(charged_minutes) AS chargedMinutes,SUM(uncharged_seconds) AS unchargedSeconds
       FROM app_usage_session WHERE started_at>=? GROUP BY package_name ORDER BY seconds DESC`, [fromIso]),

    restrictedApps: () => db.all(
      `SELECT package_name AS packageName,display_name AS displayName,enabled
       FROM app_restriction ORDER BY display_name`,
    ),
  };
}
