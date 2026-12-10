// The home page's product tabs (theme-replacement-plan §5, D3): the
// template's sections ask for a tab's products by section and tab number.
// The first tab's products came with the page (FleetCart.data.home); other
// tabs come from /api/tabs, cached; recently viewed from browser storage.
import type { Api } from '../../../../lib/client/api';
import { recentlyViewed } from '../../../../lib/client/recent';
import type { FleetCard, Fmt } from '../fleet';
import { fleetCard, type OurCard } from '../fleet';
import type { Router } from '../router';
import type { SectionTabs } from '../server/home';

declare const FleetCart: { data?: { home?: Record<string, SectionTabs> } };

export function homeRoutes(router: Router, api: Api, f: Fmt, store: string, locale: 'bn' | 'en') {
  const sections = () => FleetCart.data?.home ?? {};

  const products = async (section: string, tab: string): Promise<FleetCard[]> => {
    const s = sections()[section];
    const index = Number(tab) - 1;
    const source = s?.sources[index];
    if (!s || !source) return [];
    if (index === 0 && source !== 'recently_viewed') return s.first;
    if (source === 'recently_viewed') return recentlyViewed<FleetCard>(store).list(locale);
    const { items } = await api<{ items: OurCard[] }>(
      `/tabs?source=${encodeURIComponent(source)}`,
    );
    return items.map((card) => fleetCard(f, card));
  };

  router.get('/storefront/tab-products/sections/:section/tabs/:tab', ({ params }) =>
    products(params.section ?? '', params.tab ?? ''),
  );
  router.get('/storefront/product-grid/:section/tabs/:tab', ({ params }) =>
    products(params.section ?? '', params.tab ?? ''),
  );
  router.get('/storefront/featured-categories/:section/:tab/products', ({ params }) =>
    products(params.section ?? '', params.tab ?? ''),
  );
}
