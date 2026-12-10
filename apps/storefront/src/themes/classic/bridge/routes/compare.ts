// The template's compare calls (theme-replacement-plan D4, T3): the list is
// kept in the browser (lib/client/compare.ts), so adding and removing never
// reach the API; the compare page asks /api/compare for the cards and their
// specifications, which are cached like other product data.
import type { Api } from '../../../../lib/client/api';
import { compareList } from '../../../../lib/client/compare';
import type { Format } from '../../../../lib/client/format';
import { type Fmt, fleetCard, type OurCard } from '../fleet';
import type { Router } from '../router';

interface Spec {
  name: string;
  type: 'choice' | 'multi_choice' | 'number' | 'text' | 'boolean';
  values: string[];
  number: number | null;
  unit: string | null;
  boolean: boolean | null;
}

/** A specification as the product page shows it. */
function specValue(f: Format, s: Spec): string {
  if (s.type === 'number' && s.number !== null)
    return `${f.digits(s.number.toLocaleString('en-US'))}${s.unit ? ` ${s.unit}` : ''}`;
  if (s.type === 'boolean' && s.boolean !== null)
    return f.t(s.boolean ? 'product.yes' : 'product.no');
  return s.values.join(', ');
}

export function compareRoutes(router: Router, api: Api, f: Fmt & Format, store: string) {
  const list = compareList(store);

  router.get('/compare/products', async ({ query, signal }) => {
    if ((query as { as?: string }).as === 'ids') return list.ids();
    const ids = list.ids();
    if (!ids.length) return { products: {}, attributes: [] };
    const { items } = await api<{ items: { card: OurCard; specifications: Spec[] }[] }>(
      `/compare?ids=${ids.join(',')}`,
      signal ? { signal } : {},
    );
    list.keep(items.map((i) => i.card.id));
    const names: string[] = [];
    const products: Record<string, unknown> = {};
    for (const { card, specifications } of items) {
      const attributes = specifications
        .map((s) => ({ name: s.name, values: [{ value: specValue(f, s) }] }))
        .filter((a) => a.values[0]?.value);
      for (const a of attributes) if (!names.includes(a.name)) names.push(a.name);
      products[card.id] = { ...fleetCard(f, card), attributes };
    }
    return { products, attributes: names.map((name) => ({ name })) };
  });
  router.post('/compare/products', async ({ data }) => {
    list.add(String((data as { productId?: string }).productId ?? ''));
    return {};
  });
  router.delete('/compare/products/:id', async ({ params }) => {
    list.remove(params.id ?? '');
    return {};
  });
}
