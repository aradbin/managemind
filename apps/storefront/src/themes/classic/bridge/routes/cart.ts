// FleetCart's cart routes (theme-replacement-plan §5), answered from our
// /api/cart: lines are keyed by variant, and every answer is the whole cart.

import type { Api } from '../../../../lib/client/api';
import {
  type Cart,
  type CartCalls,
  cartCalls,
  lineName,
  lineProblem,
} from '../../../../lib/client/cart';
import type { Format } from '../../../../lib/client/format';
import { type Fmt, fleetCard, fleetCart, type OurCard } from '../fleet';
import type { Router } from '../router';
import { reply } from '../router';
import { cartCount, rememberCartCount } from '../session';
import { tracker } from '../tracking';

declare const Alpine: { store: (name: string, value?: unknown) => unknown };
declare const FleetCart: {
  data?: { mmProduct?: { card?: { id: string }; variantId?: string | null } };
};

const EMPTY_CART: Cart = {
  itemCount: 0,
  areaId: null,
  ready: false,
  maxQuantityPerLine: 0,
  lines: [],
  zone: null,
  deliveryFrom: null,
  totals: {
    subtotal: 0,
    discountTotal: 0,
    deliveryFee: 0,
    deliveryDiscount: 0,
    vatTotal: 0,
    vatIncluded: true,
    rounding: 0,
    total: 0,
  },
  promotions: [],
  code: null,
  freeDelivery: null,
};

export function cartRoutes(router: Router, api: Api, f: Fmt & Format) {
  const cart: CartCalls = cartCalls(api);
  const answer = async (call: Promise<Parameters<typeof fleetCart>[1]>) => {
    const cart = await call;
    rememberCartCount(cart.lines.length);
    const out = fleetCart(f, cart);
    for (const line of cart.lines) {
      const item = out.items[line.variantId];
      if (item) item.problem_message = lineProblem(f, line);
    }
    return out;
  };

  // Every page's side cart asks for the cart on load. A shopper with no
  // lines kept (none added, or the last order placed) gets the empty cart
  // without a request, except on the cart and checkout pages themselves.
  router.get('/cart/items', () =>
    cartCount() || /\/(cart|checkout)\/?$/.test(location.pathname)
      ? answer(cart.get())
      : fleetCart(f, EMPTY_CART),
  );

  router.post('/cart/items', async ({ query, data }) => {
    const input = { ...query, ...(data as Record<string, unknown> | null) };
    // A product with one variant sends no variant_id; its page names it (bridge/product.ts).
    const page = FleetCart.data?.mmProduct;
    const only = page?.card?.id === String(input.product_id) ? page.variantId : null;
    const variantId = String(input.variant_id ?? only ?? '');
    const quantity = Math.max(1, Number(input.quantity ?? input.qty ?? 1) || 1);
    if (!variantId) {
      return reply(422, { message: f.t('card.choose') });
    }
    const added = await cart.add(variantId, quantity);
    // Meta and GA4, once the shopper accepted them (bridge/tracking.ts).
    const line = added.lines.find((l) => l.variantId === variantId);
    if (line)
      tracker()?.addToCart({
        id: variantId,
        name: lineName(f, line),
        price: line.unitPrice,
        quantity,
      });
    return answer(Promise.resolve(added));
  });

  router.put('/cart/items/:id', ({ params, data }) => {
    const quantity = Math.max(
      1,
      Number((data as { quantity?: number } | null)?.quantity ?? 1) || 1,
    );
    return answer(cart.setQuantity(params.id ?? '', quantity));
  });

  router.delete('/cart/items/:id', ({ params }) => answer(cart.remove(params.id ?? '')));

  router.delete('/cart/clear', async () => {
    const current = await cart.get();
    let last = current;
    for (const line of current.lines) last = await cart.remove(line.variantId);
    return answer(Promise.resolve(last));
  });

  router.post('/cart/coupon', async ({ query, data }) => {
    const code = String(
      { ...query, ...(data as Record<string, unknown> | null) }.coupon ?? '',
    ).trim();
    return answer(cart.applyCode(code));
  });

  router.delete('/cart/coupon', () => answer(cart.removeCode()));

  // The one shipping method is the area's delivery zone (fleet.ts): choosing it
  // changes nothing.
  router.post('/cart/shipping-method', () => answer(cart.get()));

  // We show no tax lines to change; the cart is the answer.
  router.post('/cart/taxes', () => answer(cart.get()));

  // The cross-sells the store set on the cart's products, first line first.
  // With none, the cart page's "You might also like" goes (Cart.astro's
  // watchState): FleetCart leaves the section out when there are none.
  document.addEventListener('alpine:init', () => Alpine.store('crossSells', { none: false }));
  router.get('/cart/cross-sell-products', async ({ signal }) => {
    const ids = [...new Set((await cart.get()).lines.map((l) => l.productId))];
    const items = ids.length
      ? (
          await api<{ items: OurCard[] }>(
            `/cross-sells?ids=${ids.join(',')}`,
            signal ? { signal } : {},
          )
        ).items
      : [];
    if (!items.length) (Alpine.store('crossSells') as { none: boolean }).none = true;
    return items.map((c) => fleetCard(f, c));
  });
}
