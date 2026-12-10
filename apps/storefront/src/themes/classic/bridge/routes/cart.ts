// FleetCart's cart routes (theme-replacement-plan §5), answered from our
// /api/cart: lines are keyed by variant, and every answer is the whole cart.

import type { Api } from '../../../../lib/client/api';
import { type CartCalls, cartCalls, lineName, lineProblem } from '../../../../lib/client/cart';
import type { Format } from '../../../../lib/client/format';
import { fleetCart } from '../fleet';
import type { Router } from '../router';
import { reply } from '../router';
import { rememberCartCount } from '../session';
import { tracker } from '../tracking';

declare const FleetCart: {
  data?: { mmProduct?: { card?: { id: string }; variantId?: string | null } };
};

export function cartRoutes(router: Router, api: Api, f: Format) {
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

  router.get('/cart/items', () => answer(cart.get()));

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

  // No cross-sells yet (theme-replacement-plan D4).
  router.get('/cart/cross-sell-products', () => []);
}
