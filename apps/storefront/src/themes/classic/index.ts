// The classic theme's page templates (theme-replacement-plan §2.1), by the
// names pages/[...path].astro renders. Pages not wired yet show the 404
// page until their template is in (5c).
export { default as Cart } from './templates/Cart.astro';
export { default as Checkout } from './templates/Checkout.astro';
export { default as Home } from './templates/Home.astro';
export { default as Listing } from './templates/Listing.astro';
export {
  default as NotFound,
  default as Confirm,
  default as MetaCheckout,
  default as Account,
  default as StaticPage,
} from './templates/NotFound.astro';
export { default as Product } from './templates/Product.astro';
export { default as Thanks } from './templates/Thanks.astro';
export { default as Track } from './templates/Track.astro';
