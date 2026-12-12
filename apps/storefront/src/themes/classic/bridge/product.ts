// The product page's own wiring (theme-replacement-plan §5), loaded before
// the template's products/show script so it can wrap its ProductShow:
// - ?variant= picks the variant: the cached page was built with the default
//   one, so the gallery is redrawn for it;
// - the product joins this shopper's recently viewed list (lib/client/recent);
// - Buy now (ours, §2.2) adds to the cart, then goes to checkout.
import { whenShown } from '../../../lib/client/consent';
import { recentlyViewed } from '../../../lib/client/recent';
import type { FleetCard } from './fleet';
import { config, router } from './index';

interface PageData {
  card: FleetCard;
  /** The product's only variant, which "Add to cart" sends for it. */
  variantId: string | null;
  checkout: string;
}

// The template's globals (legacy/js/app.ts).
declare const FleetCart: { data?: { mmProduct?: PageData } };
declare const Alpine: { data: (name: string, make: (props: never) => unknown) => void };
declare const axios: { post: (url: string, data: unknown) => Promise<{ data: unknown }> };
declare const notify: (message?: string) => void;

/** What Buy now reads from the template's ProductShow. */
interface ShowState {
  isAddToCartDisabled: boolean;
  buyingNow: boolean;
  hasAnyVariant: boolean;
  cartItemForm: Record<string, unknown>;
  item: { id: string };
  $store: { cart: { updateCart: (cart: unknown) => void } };
}

type Component = Record<string, unknown> & { init?: (this: Component) => void };
type Props = { product: { id: string; variants: { uid: string }[] }; variant?: { uid: string } };

const page = FleetCart.data?.mmProduct ?? null;
const define = Alpine.data.bind(Alpine);

// Reviews come later (theme-replacement-plan D4): the tab asks for them on load.
router.get('/products/:id/reviews', () => ({ data: [], total: 0, current_page: 1, last_page: 1 }));

Alpine.data = (name: string, make: (props: never) => unknown) => {
  if (name !== 'ProductShow') return define(name, make);
  const makeShow = make as unknown as (props: Props) => Component;
  return define(name, ((props: Props) => {
    const uid = new URLSearchParams(location.search).get('variant');
    const chosen =
      uid && uid !== props.variant?.uid
        ? props.product.variants.find((v) => v.uid === uid)
        : undefined;
    const component = makeShow(chosen ? { ...props, variant: chosen } : props);
    const init = component.init;

    if (page)
      whenShown(() =>
        recentlyViewed<FleetCard>(config.store).remember(page.card.id, config.locale, page.card),
      );

    return Object.assign(component, {
      buyingNow: false,
      init(this: Component) {
        init?.call(this);
        if (chosen) (this.updateGallerySlider as () => void)();
      },
      buyNow(this: ShowState) {
        if (this.isAddToCartDisabled || this.buyingNow) return;
        this.buyingNow = true;
        axios
          .post('/cart/items', {
            ...this.cartItemForm,
            ...(this.hasAnyVariant && { variant_id: this.item.id }),
          })
          .then((response) => {
            this.$store.cart.updateCart(response.data);
            location.href = page?.checkout ?? '/checkout';
          })
          .catch(({ response }: { response: { data: { message?: string } } }) => {
            notify(response.data.message);
            this.buyingNow = false;
          });
      },
    });
  }) as never);
};
