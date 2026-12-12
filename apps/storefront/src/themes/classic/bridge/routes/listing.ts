// The products page's GET /products (theme-replacement-plan §5): FleetCart's
// filters, sort and page as our listing parameters, answered from
// /api/listings/{kind} (cached). The page's first request is answered from
// the products it came with (D3). Filters show their labels; our parameters
// take their keys, so the labels of the last answer are kept to map back.
import type { Api } from '../../../../lib/client/api';
import { type Fmt, fleetListing, type OurListing } from '../fleet';
import type { Router } from '../router';
import type { ListingSeed } from '../server/catalog';

declare const FleetCart: { data?: { mm?: ListingSeed } };

interface Params {
  query?: string | null;
  category?: string | null;
  brand?: string | null;
  attribute?: Record<string, string[]>;
  fromPrice?: number | null;
  toPrice?: number | null;
  sort?: string;
  perPage?: number | string;
  page?: number | string;
  inStock?: boolean | string;
  onSale?: boolean | string;
}

type Answer = ReturnType<typeof fleetListing>;

export function listingRoutes(router: Router, api: Api, f: Fmt) {
  let seed = FleetCart.data?.mm ?? null;
  // Value keys by filter and label, from the answers so far.
  const keys = new Map<string, string>();
  const learn = (answer: Answer) => {
    for (const a of answer.attributes)
      for (const v of a.values) keys.set(`${a.slug}\u0000${v.value}`, v.id);
  };
  if (seed) learn(seed.first);

  router.get('/products', async ({ query, signal }) => {
    const p = query as Params;
    const perPage = Number(p.perPage) || 20;
    const page = Number(p.page) || 1;
    const params = new URLSearchParams();
    const q = (p.query ?? '').trim();
    let kind: ListingSeed['kind'] = 'search';
    if (q) {
      params.set('q', q);
      if (p.category) params.set('category', p.category);
    } else if (p.category) {
      kind = 'category';
      params.set('slug', p.category);
    } else if (p.brand) {
      kind = 'brand';
      params.set('slug', p.brand);
    } else if (seed?.kind === 'collection' && seed.slug) {
      kind = 'collection';
      params.set('slug', seed.slug);
    }
    if (p.sort) params.set('sort', p.sort);
    if (page > 1) params.set('page', String(page));
    params.set('per_page', String(perPage));
    if (p.fromPrice != null) params.set('min', String(Math.max(0, Math.floor(p.fromPrice))));
    if (p.toPrice != null) params.set('max', String(Math.ceil(p.toPrice)));
    const inStock = p.inStock === true || p.inStock === 'true';
    const onSale = p.onSale === true || p.onSale === 'true';
    if (inStock) params.set('stock', '1');
    if (onSale) params.set('sale', '1');
    let filtered = p.fromPrice != null || p.toPrice != null;
    for (const [slug, labels] of Object.entries(p.attribute ?? {})) {
      const values = labels.map((label) => keys.get(`${slug}\u0000${label}`) ?? label);
      if (values.length) {
        params.set(slug, values.join(','));
        filtered = true;
      }
    }

    // The page's own first request: the products it came with.
    if (seed && !filtered) {
      const s = seed.query;
      const same =
        kind === seed.kind &&
        (q || null) === (s.q ?? null) &&
        (params.get('slug') ?? seed.slug) === seed.slug &&
        (p.sort ?? s.sort) === s.sort &&
        page === s.page &&
        perPage === (s.perPage ?? 20) &&
        inStock === s.inStock &&
        onSale === Boolean(s.onSale) &&
        !s.min &&
        !s.max &&
        !Object.keys(s.attributes).length &&
        !Object.keys(s.options).length;
      const first = seed.first;
      seed = { ...seed, first: undefined as never };
      if (same && first) return first;
    }

    const data = await api<{ listing: OurListing | null }>(
      `/listings/${kind}?${params}`,
      signal ? { signal } : {},
    );
    const answer = fleetListing(f, data.listing, perPage);
    learn(answer);
    return answer;
  });
}
