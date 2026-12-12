// The page's per-shopper parts (theme-replacement-plan §5, the template's
// mock/request.ts job). Store pages are cached for everyone, so the server
// can't write them: the browser fills them in before Alpine starts, from
// what it keeps itself, with no request.
// - Signed in or not: a hint cookie the account page sets on sign-in and
//   clears on sign-out (the session cookie itself stays under /api, unread
//   by scripts). Stale after a session expires: the account link then shows
//   the sign-in screen, which is where it leads anyway.
// - The cart's line count: kept after every cart answer (routes/cart.ts).
// The template's [data-auth="user"|"guest"] parts: one stays, the other
// goes. Without accounts everyone is a guest (the account links aren't
// rendered at all then: site.accounts).
import type { ShopConfig } from './index';

declare const FleetCart: { loggedIn: boolean; cartQuantity: number };

export const SIGNED_IN_COOKIE = 'mm_signed_in';
const CART_COUNT = 'mm_cart_count';

export const signedIn = () =>
  document.cookie.split('; ').some((c) => c === `${SIGNED_IN_COOKIE}=1`);

/** The account page: remember the sign-in (or forget it) for the header. */
export function rememberSignIn(on: boolean) {
  document.cookie = on
    ? `${SIGNED_IN_COOKIE}=1; path=/; max-age=${30 * 86_400}; samesite=lax`
    : `${SIGNED_IN_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function rememberCartCount(count: number) {
  try {
    if (count) localStorage.setItem(CART_COUNT, String(count));
    else localStorage.removeItem(CART_COUNT);
  } catch {
    // No storage: the count shows once the cart is fetched.
  }
}

export function cartCount(): number {
  try {
    return Number(localStorage.getItem(CART_COUNT)) || 0;
  } catch {
    return 0;
  }
}

export function setupSession(config: ShopConfig & { shop?: { accounts?: boolean } }) {
  const user = config.shop?.accounts !== false && signedIn();
  FleetCart.loggedIn = user;
  FleetCart.cartQuantity = cartCount();
  for (const el of document.querySelectorAll<HTMLElement>('[data-auth]')) {
    if (el.dataset.auth === (user ? 'user' : 'guest')) el.removeAttribute('data-auth');
    else el.remove();
  }
}
