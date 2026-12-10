// The header's search suggestions (theme-replacement-plan §5, D4 T1):
// FleetCart's GET /suggestions, answered from /api/suggestions (cached).
// Names go into the template's x-html, so they are escaped here.
import type { Api } from '../../../../lib/client/api';
import { type Fmt, fleetCard, type OurCard } from '../fleet';
import type { Router } from '../router';

interface Answer {
  categories: { id: string; slug: string; name: string }[];
  products: OurCard[];
  remaining: number;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function searchRoutes(router: Router, api: Api, f: Fmt, prefix: string) {
  router.get('/suggestions', async ({ query, signal }) => {
    const q = String(query.query ?? '').trim();
    const params = new URLSearchParams({ q });
    if (query.category) params.set('category', String(query.category));
    const data = await api<Answer>(`/suggestions?${params}`, signal ? { signal } : {});
    return {
      categories: data.categories.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        url: `${prefix}/categories/${encodeURIComponent(c.slug)}`,
      })),
      products: data.products.map((card) => ({
        ...fleetCard(f, card),
        name: escapeHtml(card.title),
        url: `${prefix}/products/${encodeURIComponent(card.slug)}`,
      })),
      remaining: data.remaining,
    };
  });
}
