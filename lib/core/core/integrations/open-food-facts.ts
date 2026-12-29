import type { Db } from '../db';
import type { FetchLike } from './open-library';
export interface FoodProductInfo {
  barcode: string;
  name: string;
  brands: string;
  quantity: string;
  ingredientsText: string;
  allergens: string;
  nutritionFacts: Record<string, unknown>;
  source: 'open_food_facts';
  dataQuality: 'community_submitted_unverified';
}

/** Read-only, user-triggered barcode lookup. Product data is community supplied and may be incomplete. */
export class OpenFoodFactsClient {
  constructor(
    private readonly fetcher: FetchLike,
    private readonly userAgent: string,
    private readonly db?: Db,
    private readonly now: () => Date = () => new Date(),
  ) {
    if (!/^[^/]+\/[^ ]+ \(.+\)$/.test(userAgent)) throw new Error('User-Agent must identify app, version and contact');
  }

  async getByBarcode(barcode: string, refresh = false): Promise<FoodProductInfo | null> {
    if (!/^\d{8,14}$/.test(barcode)) throw new Error('Barcode must contain 8–14 digits');
    const cacheKey = `openfoodfacts:product:${barcode}`;
    const cached = this.db?.first<{ payload_json: string; expires_at: string }>(
      'SELECT payload_json,expires_at FROM external_cache WHERE cache_key=?', [cacheKey],
    );
    if (!refresh && cached && cached.expires_at > this.now().toISOString()) {
      try { return JSON.parse(cached.payload_json) as FoodProductInfo; } catch { /* fetch fresh below */ }
    }
    const fields = 'code,product_name,brands,quantity,ingredients_text,allergens,nutriments';
    const url = `https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(barcode)}?fields=${encodeURIComponent(fields)}`;
    const response = await this.fetcher(url, { headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
    if (!response.ok) {
      const retryAfter = response.headers.get('Retry-After');
      throw new Error(`Open Food Facts returned ${response.status}${retryAfter ? `; retry after ${retryAfter}` : ''}`);
    }
    const result = await response.json() as { status?: string; product?: Record<string, unknown> };
    if (result.status !== 'success' || !result.product) return null;
    const p = result.product;
    const mapped: FoodProductInfo = {
      barcode: String(p.code ?? barcode),
      name: String(p.product_name ?? 'Unknown product'),
      brands: String(p.brands ?? ''),
      quantity: String(p.quantity ?? ''),
      ingredientsText: String(p.ingredients_text ?? ''),
      allergens: String(p.allergens ?? ''),
      nutritionFacts: p.nutriments && typeof p.nutriments === 'object' ? p.nutriments as Record<string, unknown> : {},
      source: 'open_food_facts',
      dataQuality: 'community_submitted_unverified',
    };
    if (this.db) {
      const fetched = this.now();
      this.db.run(`INSERT INTO external_cache(cache_key,provider,payload_json,fetched_at,expires_at) VALUES (?,?,?,?,?)
        ON CONFLICT(cache_key) DO UPDATE SET provider=excluded.provider,payload_json=excluded.payload_json,
        fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`,
      [cacheKey, 'openfoodfacts', JSON.stringify(mapped), fetched.toISOString(), new Date(fetched.getTime() + 7 * 86400000).toISOString()]);
    }
    return mapped;
  }
}
