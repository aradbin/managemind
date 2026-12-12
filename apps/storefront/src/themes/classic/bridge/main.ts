// The bridge's entry (theme-replacement-plan §5), loaded after the template's
// app.ts and before its main.ts: every route the template's scripts call.
import { accountCalls } from '../../../lib/client/account';
import { api, config, format, router } from './index';
import { cartRoutes } from './routes/cart';
import { compareRoutes } from './routes/compare';
import { homeRoutes } from './routes/home';
import { listingRoutes } from './routes/listing';
import { searchRoutes } from './routes/search';
import { wishlistRoutes } from './routes/wishlist';
import { setupSession } from './session';
import { staggerInit } from './stagger';
import { setupTracking } from './tracking';

declare const Alpine: { store: (name: string) => unknown } & Parameters<typeof staggerInit>[0];
declare const FleetCart: { loggedIn: boolean };

setupSession(config);
setupTracking(router);
cartRoutes(router, api, format);
compareRoutes(router, api, format, config.store);
homeRoutes(router, api, format, config.store, config.locale);
searchRoutes(router, api, format, config.prefix);
listingRoutes(router, api, format);
wishlistRoutes(router, accountCalls(api), format);
staggerInit(Alpine, document);

// A guest's heart leads to our sign-in, which comes back here (the template
// goes to /login, which we don't have: D5).
document.addEventListener('alpine:init', () => {
  const wishlist = Alpine.store('wishlist') as { addToWishlist(id: string): Promise<void> } | null;
  if (!wishlist) return;
  const add = wishlist.addToWishlist.bind(wishlist);
  wishlist.addToWishlist = async (id: string) => {
    if (FleetCart.loggedIn) return add(id);
    const account = (config as typeof config & { links: { account: string } }).links.account;
    location.assign(
      `${account}/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`,
    );
  };
});
