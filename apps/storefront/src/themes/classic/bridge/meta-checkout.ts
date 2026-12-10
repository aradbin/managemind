// Meta Shops' checkout URL (phase-9-plan §3.1.5, templates/MetaCheckout.astro).
// Meta sends a shopper who taps "Checkout" in a Facebook or Instagram shop
// here, with the cart in the query: products=<variant id>:<quantity>,…, an
// optional coupon and cart_origin. The variants go into the cart through the
// same API as the product page, with prices and stock from the server; then
// checkout opens, or the cart when something couldn't be added, where its
// lines say why.
import { cartCalls } from '../../../lib/client/cart';
import { metaCart } from '../../../lib/client/meta';
import { api, config, format } from './index';
import { rememberCartCount } from './session';

const links = (config as typeof config & { links: { cart: string; checkout: string } }).links;
const carts = cartCalls(api);

async function run() {
  const query = new URLSearchParams(location.search);
  const lines = metaCart(query);
  let complete = lines.length > 0;
  for (const line of lines) {
    try {
      rememberCartCount((await carts.add(line.variantId, line.quantity)).lines.length);
    } catch {
      complete = false;
    }
  }
  const coupon = query.get('coupon')?.trim().slice(0, 32);
  if (coupon) {
    try {
      await carts.applyCode(coupon);
    } catch {
      // A code that doesn't apply is shown in the cart; the order can go on without it.
    }
  }
  location.replace(complete ? links.checkout : links.cart);
}

const status = document.querySelector<HTMLElement>('[data-meta-checkout]');
if (status) {
  run().catch(() => {
    status.textContent = format.t('cart.error');
    status.classList.replace('text-neutral-500', 'text-red-500');
  });
}
