import { Context } from '../../core/events';

/**
 * Private local search index. Sensitive finance, health, food and precise location data
 * are deliberately excluded. A sequence cursor makes the index self-refreshing.
 */
export function searchCommands(ctx: Context) {
  const { db } = ctx;
  const sources = [
    { type: 'task', sql: `SELECT id,title,description AS body FROM task WHERE archived_on IS NULL` },
    { type: 'routine', sql: `SELECT id,title,'' AS body FROM routine WHERE archived_on IS NULL` },
    { type: 'goal', sql: `SELECT id,title,description AS body FROM personal_goal WHERE status<>'archived'` },
    { type: 'project', sql: `SELECT id,title,description AS body FROM project WHERE status<>'archived'` },
    { type: 'milestone', sql: `SELECT id,title,'' AS body FROM project_milestone WHERE status<>'cancelled'` },
    { type: 'note', sql: `SELECT id,title,body FROM knowledge_note WHERE archived=0` },
    { type: 'topic', sql: `SELECT id,title,'' AS body FROM study_topic` },
    { type: 'subject', sql: `SELECT id,title,description AS body FROM study_subject WHERE archived=0` },
    { type: 'book', sql: `SELECT id,title,authors_json AS body FROM personal_book WHERE status<>'abandoned'` },
    { type: 'skill', sql: `SELECT id,title,area AS body FROM practical_skill` },
  ] as const;
  const latestEventSeq = () => db.first<{ seq: number }>('SELECT COALESCE(MAX(seq),0) AS seq FROM domain_event')!.seq;
  const readCursor = () => Number(db.first<{ value: string }>("SELECT value FROM meta WHERE key='search:last_seq'")?.value ?? -1);
  const writeCursor = (seq: number) => db.run("INSERT INTO meta(key,value) VALUES ('search:last_seq',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [String(seq)]);

  function rebuild() {
    return db.transaction(() => {
      db.exec('DELETE FROM search_document');
      const now = ctx.clock.now().toISOString();
      for (const source of sources) {
        for (const row of db.all<{ id: string; title: string; body: string }>(source.sql)) {
          db.run(`INSERT OR REPLACE INTO search_document(id,entity_type,entity_id,title,body,updated_at)
            VALUES (?,?,?,?,?,?)`, [`${source.type}:${row.id}`, source.type, row.id, row.title, row.body ?? '', now]);
        }
      }
      writeCursor(latestEventSeq());
      return db.first<{ count: number }>('SELECT COUNT(*) AS count FROM search_document')!.count;
    });
  }

  return {
    reindexAll: rebuild,
    /** Full rebuild on an event cursor change is intentionally conservative and deterministic. */
    syncFromEvents() {
      const latest = latestEventSeq();
      if (readCursor() < latest) return rebuild();
      return db.first<{ count: number }>('SELECT COUNT(*) AS count FROM search_document')!.count;
    },
  };
}

export function searchQueries(ctx: Context) {
  const index = searchCommands(ctx);
  return {
    search(query: string, limit = 50) {
      const q = query.trim();
      if (!q || q.length > 120) return [];
      index.syncFromEvents();
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      return ctx.db.all(`SELECT entity_type AS type,entity_id AS id,title,body,updated_at AS updatedAt
        FROM search_document WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'
        ORDER BY CASE WHEN title LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END,updated_at DESC LIMIT ?`,
      [like, like, like, Math.max(1, Math.min(100, Math.trunc(limit)))]);
    },
    timeline(limit = 100) {
      return ctx.db.all(`SELECT seq,type,aggregate_id AS aggregateId,payload,occurred_at AS occurredAt,
        time_zone AS timeZone,local_date AS localDate FROM domain_event ORDER BY seq DESC LIMIT ?`,
      [Math.max(1, Math.min(500, Math.trunc(limit)))]);
    },
  };
}
