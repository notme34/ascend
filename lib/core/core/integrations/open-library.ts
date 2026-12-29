import type { Db } from '../db';

export interface FetchLike {
  (input: string, init?: { headers?: Record<string, string> }): Promise<{
    ok: boolean;
    status: number;
    headers: { get(name: string): string | null };
    json(): Promise<unknown>;
  }>;
}
export interface BookSearchItem {
  title: string;
  authorNames: string[];
  firstPublishYear?: number;
  editionCount?: number;
  openLibraryKey?: string;
  isbn?: string;
}

/** Human-triggered book metadata lookup. Cache the results; never use this as a bulk catalogue backend. */
export class OpenLibraryClient {
  constructor(
    private readonly fetcher: FetchLike,
    private readonly db?: Db,
    private readonly userAgent = 'ASCEND/1.0 (contact configured in app settings)',
    private readonly now: () => Date = () => new Date(),
  ) {}

  async search(query: string, limit = 10, refresh = false): Promise<BookSearchItem[]> {
    const q = query.trim();
    if (!q || q.length > 180) throw new Error('Invalid book query');
    const n = Math.max(1, Math.min(20, Math.trunc(limit)));
    const cacheKey = `openlibrary:search:${q.toLocaleLowerCase()}:${n}`;
    const cached = this.db?.first<{ payload_json: string; expires_at: string }>(
      'SELECT payload_json,expires_at FROM external_cache WHERE cache_key=?', [cacheKey],
    );
    if (!refresh && cached && cached.expires_at > this.now().toISOString()) {
      try { return JSON.parse(cached.payload_json) as BookSearchItem[]; } catch { /* fetch fresh */ }
    }
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=${n}&fields=title,author_name,first_publish_year,edition_count,key,isbn`;
    const res = await this.fetcher(url, { headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Open Library returned ${res.status}`);
    const body = await res.json() as { docs?: Array<Record<string, unknown>> };
    const results = (body.docs ?? []).map((d) => ({
      title: String(d.title ?? 'Untitled'),
      authorNames: Array.isArray(d.author_name) ? d.author_name.map(String) : [],
      firstPublishYear: typeof d.first_publish_year === 'number' ? d.first_publish_year : undefined,
      editionCount: typeof d.edition_count === 'number' ? d.edition_count : undefined,
      openLibraryKey: typeof d.key === 'string' ? d.key : undefined,
      isbn: Array.isArray(d.isbn) && typeof d.isbn[0] === 'string' ? d.isbn[0] : undefined,
    }));
    if (this.db) {
      const fetched = this.now();
      this.db.run(`INSERT INTO external_cache(cache_key,provider,payload_json,fetched_at,expires_at) VALUES (?,?,?,?,?)
        ON CONFLICT(cache_key) DO UPDATE SET provider=excluded.provider,payload_json=excluded.payload_json,
        fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`,
      [cacheKey, 'openlibrary', JSON.stringify(results), fetched.toISOString(), new Date(fetched.getTime() + 30 * 86400000).toISOString()]);
    }
    return results;
  }
}
