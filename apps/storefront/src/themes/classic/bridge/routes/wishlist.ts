// The template's wishlist calls (theme-replacement-plan D4, T2): its store
// asks for the saved IDs when the shopper is signed in, and saves and removes
// as the hearts are clicked; the account's wishlist page lists them as cards,
// ten a page. Answered from /api/account/wishlist. A signed-out shopper has
// none (and the bridge sends them to sign in before saving).
import { type AccountCalls, signedOut } from '../../../../lib/client/account';
import { type Fmt, fleetCard, type OurCard } from '../fleet';
import type { Router } from '../router';
import { rememberSignIn } from '../session';

export function wishlistRoutes(router: Router, account: AccountCalls, f: Fmt) {
  router.get('/account/wishlist/products', async ({ query }) => {
    if ((query as { as?: string }).as === 'ids') {
      try {
        return (await account.wishlist()).ids;
      } catch (e) {
        if (!signedOut(e)) throw e;
        rememberSignIn(false);
        return [];
      }
    }
    const page = Number((query as { page?: string }).page) || 1;
    const found = await account.wishlistProducts(page);
    return {
      data: found.items.map((card) => fleetCard(f, card as OurCard)),
      total: found.total,
      current_page: found.page,
      last_page: found.pageCount,
      per_page: 10,
    };
  });
  router.post('/account/wishlist/products', async ({ data }) => {
    await account.save(String((data as { productId?: string }).productId ?? ''));
    return {};
  });
  router.delete('/account/wishlist/products/:id', async ({ params }) => {
    await account.unsave(params.id ?? '');
    return {};
  });
}
