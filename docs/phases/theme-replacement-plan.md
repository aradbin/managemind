# Theme replacement plan: the FleetCart template replaces the `classic` theme

- Status: **Built** on `storefront/fleetcart`. Every question is decided (§12, D1–D13). The visual check is in [theme-replacement-report.md](theme-replacement-report.md), the decision in [ADR 0036](../adr/0036-storefront-template.md). Lighthouse items open for the owner are in the report §7. The owner adds observations next.
- Date: 2026-12-09
- Branch: `storefront/fleetcart`. Small commits in the order of §10. No PR until the owner asks.
- Replaces ADR 0035 (the storefront redesign) once approved; a new ADR records the switch (§11).

## Inputs

| Input | Value | Note |
| --- | --- | --- |
| `TEMPLATE_PATH` | `design/storefront-astro/` | Kept untouched as the reference until the visual check was done, then removed (D12); it stays in git history, last at commit `da43b2e` |
| `THEME_NAME` | `classic` | Stored themes' `name` needs no change |
| `PRESET_NAME` | `general` | The only preset. `fashion` and `grocery` go |
| `EXISTING_STORES` | `reset` | There are no production stores. The only store is the seeded demo store (`demo`, preset `general`), which gets the new preset. So no compatibility work is needed for saved themes, and the schema changes shape freely (D6) |

## The job

The template is the specification **and** the source code. The storefront must look and feel exactly like it, pixel for pixel where the content is the same. This is a replacement, not a redesign: the current theme (`apps/storefront/src/themes/classic/`) and its three presets are removed, the template's code goes in, and that code is wired to our API and theme settings. Nothing of the old design (markup, CSS, class names, spacing, icons, animations) remains.

For features, neither side wins by default. Our good features are kept, drawn with the template's own components. The template's good features are added, with the backend they need, as the owner decided item by item (§7, D4).

## Rules

These are the owner's rules, adjusted for this template, which is an Astro port of FleetCart that runs on Alpine.js.

1. **Copy first, then wire.** The first theme commit puts the template's files into `themes/classic/` unchanged: the same markup, the same CSS byte for byte, the same assets, class names and Alpine components. Every later commit is wiring, so `git diff <that commit>` shows exactly what changed in the template's code. `TEMPLATE_PATH` stays untouched.
2. **The only changes allowed to the template's code:**
   - a. Replace hardcoded content (text, prices, product data, images, links) with API data, `ctx.t()` keys, `ctx.d` number and date formatting, the store's URL helpers (`lib/links.ts`) and media helpers (`srcset`, `fileFor` in `lib/page.ts`).
   - b. Replace literal colours, the font family and corner radii with CSS variables fed by the theme tokens. The preset's token values are the template's exact values.
   - c. Split pages into Astro components, theme sections and the page templates the theme contract needs.
   - d. Add `data-*` hooks and scripts so our features work. This includes **the bridge** (§5): a script that answers the template's own data requests from our API, so the template's Alpine components run unchanged.
   - e. Repeat a pattern the template already has (a list item, a card, a state) for more data.

   Anything else (accessibility, pages that work without JavaScript, performance budgets) is **stopped and asked**, with what and why. §12 records what the owner has already decided.
3. **Nothing visual from the old theme**: no CSS, markup, icons or class names. Behaviour logic is the exception (rule 6).
4. **The template's runtime stays**: Alpine.js and its components, unchanged. No React or other framework is added. The JavaScript budget is raised to fit the template (D1).
5. **Tailwind stays** with the template's exact config, at build time only. Every font and asset is self-hosted: no Google Fonts and no CDNs.
6. **Business behaviour must not regress.** Before the old theme is deleted, its theme-independent logic moves to `apps/storefront/src/lib/client/` as DOM-free modules with tests (§8). The new theme's scripts and the bridge bind those modules to the template's markup. "Behaviour" means the rules: prices, stock, validation, the phone code, Turnstile, payments, the Meta and attribution events, consent. It doesn't mean the old UX patterns. Where the template has its own way of doing something (numbered pages, the side cart drawer, sending products with options to the product page), the template's way is used, and our old pattern goes.
7. **When the template lacks a page, state or component** our features need, it is built only from the template's own components, tokens and patterns. It goes on the list **"Designed by the agent, not in the template"** (§3) for the owner's review. Never from the old design.

## 1. The template, measured

- **Pages:** home; shop and search, category, brand and tag listings; product; cart; checkout; order complete; login, register, password reset; account (dashboard, orders, order view, downloads, wishlist, notifications, reviews, addresses, profile); blog (posts, post, category, tag); brands; categories; compare; contact; CMS pages; 404.
- **Source:** about 400 files of code and markup:
  - 69 Alpine and TypeScript modules in `src/legacy/js`;
  - 18 CSS files;
  - 57 Lucide icons and the line-awesome icon font;
  - 22 language files.

  On top of that come 1,287 demo images (70 MB), never copied, and the demo data and fake backend (`src/data`, `src/mock`), also never copied.
- **How it gets data:** pages render from JSON at build time. In the browser, the legacy code calls FleetCart's Laravel routes through axios, and `src/mock` answers them with an axios adapter. `src/mock/request.ts` fills in the parts Laravel would render from the session (cart count, signed-in parts, the order complete page).
- **JavaScript per page**, gzipped. These are measured from the template's build with the fake backend removed, on Dec 9:

  | Page | Today | Without axios | Note |
  | --- | --- | --- | --- |
  | Home | 62 KB | about 40 KB | Alpine 20 KB, embla 9 KB, the app's own code |
  | Listing | 71 KB | about 49 KB | + noUiSlider 10 KB |
  | Product | 85 KB | about 63 KB | + glightbox 16 KB, drift-zoom 4 KB |
  | Cart | 60 KB | about 38 KB | |
  | Checkout | 63 KB | about 41 KB | |
  | Account | 60 KB | about 38 KB | |
  | Login | 19 KB | 19 KB | |

  The bridge and our extracted modules (phone code, Area field, events, consent) add an estimated 8–15 KB, depending on the page. For comparison, the old theme loads about 10–15 KB per page, and 32 KB for all its pages together. The old budget was 50 KB per page (phase-3-plan §8); D1 sets the new one.
- **CSS per page:** 41–47 KB gzipped (`app.css` plus page CSS). Today our pages inline their CSS; the template's is served as one cached file instead (D8).
- **Fonts:** Poppins, from Google Fonts. It has no Bangla letters.

## 2. Pages

### 2.1 The template's pages → our page templates

`[...path].astro` renders one of twelve templates by route kind, plus `layouts/StoreMessage.astro` for store status pages.

| Template page | Becomes | Our URL |
| --- | --- | --- |
| Home | `Home` | `/` |
| Shop, search (`/products?query=`) | `Listing` (search) | `/search?q=` |
| Category listing | `Listing` (category) | `/categories/{slug}` |
| none (same markup) | `Listing` (collection) | `/collections/{slug}` |
| Brand listing | `Listing` (brand): **new route kind** (D5) | `/brands/{slug}` |
| Tag listing | `Listing` (search for the tag) | `/search?q={tag}` |
| Product | `Product` | `/products/{slug}` |
| Cart | `Cart` | `/cart` |
| Checkout | `Checkout` | `/checkout` |
| Order complete | `Thanks` | `/orders/thanks` |
| Account dashboard, orders, order view, addresses, profile | `Account`, one URL per tab (D5) | `/account`, `/account/orders`, `/account/orders/{number}`, `/account/addresses`, `/account/profile` |
| Account wishlist | `Account` (D4) | `/account/wishlist` |
| Login, register | `Account`, signed out: the login card runs sign-in by code; register is unused (D5) | `/account` |
| Password reset | none: we sign in with a code (D4) | none |
| Account downloads, notifications, reviews | none (D4) | none |
| Categories index | **new** `Categories` template (D5) | `/categories` |
| Brands index | **new** `Brands` template (D5) | `/brands` |
| Compare | **new** `Compare` template (D5) | `/compare` |
| Contact | **new** `Contact` template (D5) | `/contact` |
| CMS page | `StaticPage` | `/pages/{slug}` |
| Blog pages | none (D4) | none |
| 404 | `NotFound` | any |
| none | `StoreMessage` (maintenance, closed, not found, busy): designed by the agent from the template's 404 | any |

### 2.2 Our pages and states the template doesn't have

These all go on the "Designed by the agent" list (§3).

| Ours | Built from the template's |
| --- | --- |
| `Track`: find an order, status line, parcels, cancel, returns with photos | Account order view, `OrdersTable`, `Panel`, form fields |
| `Confirm`: the SMS link to confirm or cancel a COD order | Order view, buttons |
| `MetaCheckout`: no UI, it fills the cart and goes to checkout | none |
| Checkout's phone-code dialog with resend countdown | Its modal and drawer patterns, form fields |
| Checkout's searchable Area field | Its header search dropdown and form fields |
| Checkout states: price changed, too many orders, COD refused, holiday mode, empty cart, no way to pay | `Badge`, `Panel`, its alert styles |
| Thank-you details: what to pay and when, Pay now, Copy order number | Order complete page's panels |
| Sign-in by code (email or phone, then the code) | The login page, its auth layout |
| Account: saved addresses with the Area field, Make default, Delete with Undo; Order again | Account addresses page, order view, toast |
| Delivery, COD and return-window box (product page and cart) | The product page's features list |
| Order on WhatsApp, Buy now | Its buttons |
| Floating WhatsApp and Messenger chat buttons | Its scroll-to-top button |
| Consent banner with Accept and Decline | Its cookie bar |
| Announcement bar and holiday notice | Its top nav |
| In stock and On sale filters | Its filter sidebar blocks |
| "Did you mean" on empty search | Its empty-results block |
| Loading and error states not in the template | Its skeletons, loader, toasts |

## 3. "Designed by the agent, not in the template"

This list starts as §2.2. It grew during the build, and the owner reviews it. Each item says which template components it was made from. None of them borrows anything from the old theme.

### 3.1 Pages, panels and states

Every row of §2.2 was built as planned, with these specifics:

| Ours | Built from the template's | Where |
| --- | --- | --- |
| Track: find-order form, the order with our five steps, parcels, courier updates, Pay now, WhatsApp, Cancel, return request | Sign-in page's heading, fields and button; account order page's panels, badge, items table, customer panel | `templates/Track.astro`, `components/mm/OrderView.astro`, `components/mm/ReturnPanel.astro` |
| Confirm (SMS link) and Meta checkout | Checkout layout; order complete page's heading, summary card, buttons, loading spinner | `templates/Confirm.astro`, `templates/MetaCheckout.astro` |
| Checkout: mobile number first, email as the store asks, saved address, the Area field, the address line, the delivery zone as the only shipping method, COD / delivery charge online / online | The checkout page's form fields and its shipping and payment radio blocks; the header search's suggestion panel for the Area list | `components/checkout/*` |
| Checkout's phone-code dialog with resend countdown | Its modal | `components/mm/OtpDialog.astro` |
| Checkout refusals: price changed, too many orders, COD refused, holiday, no way to pay | Its alerts and `Panel` | `templates/Checkout.astro` |
| Checkout with no cart goes to the cart before anything loads (from the cart count cookie, since the page is cached) | none: a redirect | `layouts/CheckoutLayout.astro` |
| Order complete: what to pay and when, Pay now, Copy order number, WhatsApp | The order complete page's panels and buttons | `templates/Thanks.astro` |
| Sign-in by a code to the email or mobile number | The login page and its auth layout | `components/mm/account/SignInPage.astro` |
| Account: addresses with the Area field, delete with a confirm dialog (the old Undo toast is dropped), Order again on the orders table, one order with Pay, Cancel and return | Account address cards, form and delete dialog; orders table; order page | `templates/Account.astro`, `components/mm/account/`, `components/account/` |
| Wishlist tab and the dashboard's saved-items card | The template's wishlist page and account dashboard cards | `components/mm/account/` |
| Delivery, COD and return window box (product page, cart) | The product page's features list | `components/mm/ProductFacts.astro` |
| Buy now, Order on WhatsApp or Messenger | Its product page buttons | `templates/Product.astro` |
| A cart line's problem (gone, not enough stock, over the limit) under its name, page and side cart | Its small red helper text | `templates/Cart.astro`, side cart |
| Floating WhatsApp and Messenger buttons | Its scroll-to-top button | layout |
| Consent bar with Accept and Decline; Cookie settings link under the copyright reopens it | Its cookie bar; its footer links | layout, footer |
| Announcement bar and holiday notice | Its top nav | layout |
| In stock and On sale filters | Its filter sidebar's checkbox block | listing sidebar |
| "Did you mean" on an empty search | Its empty-results block | listing |
| Store message page (maintenance, closed, not found, busy) | Its 404 page | `layouts/StoreMessage.astro` |
| Contact form's sent and refused states | Its contact page and toasts | `templates/Contact.astro` |
| Language switch on phones, in the side menu's More tab | The side menu's own links (the template's switch is in the top bar, hidden on phones) | side menu |
| TikTok, LinkedIn and Pinterest in the footer | Its share links (line-awesome brand icons) | footer |

### 3.2 Small additions for accessibility and SEO

Invisible or nearly so; each was found by the E2E's axe check or Lighthouse:
- one `h1` per page: pages whose template has none (home, listings, checkout, compare) get a screen-reader-only one;
- our icon-font icons hidden from screen readers;
- home product tabs and the side menu tabs work from a keyboard (tab roles, arrow keys);
- the phone search icon is a button;
- repeated product image links in the cart, side cart, checkout summary and wishlist are out of the tab order, as the template's cards already do;
- the price filter's fields and slider handles have names;
- banners without a link are a block, not an empty link;
- the buttons that open a category's sub-categories (listing sidebar, side menu) are named after the category;
- the Area field points at its active option only while the list is open;
- checkout focuses the first field with an error; Escape closes panels;
- account tables that scroll on phones are reachable by keyboard and named;
- links inside text (returns policy, sign in, WhatsApp, call) are underlined, so colour isn't the only cue.

### 3.3 Behaviour wired in

- The side cart's free-delivery bar follows the pricing engine's threshold.
- Thanks and order pages list the lines before the order's discounts, so they add up.
- A one-item return is chosen already.
- Counts, quantities, page numbers and discounts are drawn in the store's numerals.
- `?variant=` picks the variant in the browser.

## 3A. Departures from the template's code beyond rule 2

Every change to the template's code that rule 2 doesn't cover. Each was agreed in §12 or is an invisible fix listed here for review.

| Change | Why | Agreed |
| --- | --- | --- |
| `--color-neutral-400`, `red-500`, `red-600`, `green-500` darkened in `legacy/css/app.css` | WCAG AA contrast (axe and Lighthouse) | D7 |
| axios replaced by the bridge's wrapper, through the build config | 22 KB per page | D2 |
| The CSS is one linked file, not inlined | Cached across pages | D8 |
| Speculation Rules on cacheable pages | Faster next page | D10 |
| The first products of listings and home tabs come with the page | No request before the first products | D3 |
| `TAB_PRODUCTS` = 14 | The template's grid is two rows of seven | data, no markup |
| The side cart's getters read our cart's totals and problems | Our cart's shape | wiring |
| The §3.2 accessibility fixes (roles, names, tab order, underlines, `h1`s) | axe and Lighthouse; the E2E requires zero violations | listed for review |
| Slides and banners with no image set no `url(#)` | The browser fetched the page itself as an image | listed for review |
| The track form is in the HTML (`x-show`, not `x-if`) | CLS 0.35 on the track page | listed for review |
| Listings arrive with the template's skeleton cards in the grid, removed when Alpine draws the products; the skeleton's star row hidden while reviews are | CLS 0.56 on the category page | owner, Dec 12 (D3 follow-up, option a) |
| The Taka sign comes from its own 2.5 KB cut of Hind Siliguri, so English pages don't download the Bangla font | 214 KB of fonts on English pages | owner, Dec 12 |
| Home sections after the first, and the layout's hidden panels (side menu, side cart, popups), start in tasks of their own right after the rest (`bridge/stagger.ts`), not all in `Alpine.start()`; the sections only once they come within a screen of the viewport | TBT on home | owner, Dec 12 |
| The store message page's styles stay on that page | They leaked into every page's CSS | a fix to ours, not the template's |
| The template's reviews, flash sale, blog, newsletter, currency switcher and notifications hidden | Not built yet or never (D4) | D4 |
| The header search has no category picker; the suggestions still offer categories, and a search covers the whole store | Not needed alongside the category suggestions | owner, Dec 13 |
| Below 1200 px the slider's two banners sit side by side under it (10:7, cropped like on desktop), where the template hides them | Owner's request; no change to LCP, CLS or TBT on the phone home page (local Lighthouse, 3 runs each) | owner, Dec 13 |
| No product carousels: the home product sections (tabs above, tabs right, product grid, featured categories), the product page's related products and the cart's suggestions are still grids (`ProductGridList.astro`, `legacy/css/components/product-grid.css`): two rows of two on phones; one row, or two for the product grid and related products, from 576 px, at the template's card widths. `ProductSlider`/`ProductSlide` are removed | Carousels hide most of their products from non-technical shoppers, and the home page's carousels were most of its TBT (local, phone: 158–236 ms before, 1–83 ms after) | owner, Dec 13 |
| A "View all" pill under each home product section, to the active tab's full list: the shop sorted newest or best selling, on sale, or the tab's category or collection; none for recently viewed (`ViewAll.astro`, `HomeData.collections`) | The cards past the grid are one obvious tap away | owner, Dec 13 |
| The features strips (home and product page) are still grids: every feature in view, two to a row on phones, an odd last one full width | They scrolled on their own | owner, Dec 13 |
| Top brands are a still grid of up to two rows, with an "All brands" pill to `/brands` | It scrolled on its own | owner, Dec 13 |
| The product page's up-sells are a plain list of up to six, not a carousel of five per page | Same reason | owner, Dec 13 |
| The general preset's slider (and a new slider section in the admin) starts with autoplay off | Slides that move while shoppers read; the switch stays in the theme editor | owner, Dec 13 |
| The product card's wishlist and compare buttons are always shown on touch screens (`pointer-coarse`) and on keyboard focus; the template revealed them on hover only, and hid them below 992 px | Phones can't hover, so shoppers there could never reach them from a card | owner, Dec 14 |
| A category's banner is also drawn with the page, removed when Alpine draws the template's own | Nothing moves when the scripts start | listed for review |
| The cart's "You might also like" goes when the cart's products have no cross-sells, through the template's own `watchState` (`$store.cart.isEmpty \|\| $store.crossSells.none`) | FleetCart leaves the section out when there are none; the template's would show a title over an empty slider | listed for review |

## 4. Home sections

The template's home, top to bottom (`pages/index.astro`, `data/home.json`). Each block gets a section type, so the preset reproduces the home page exactly.

| Template block | Its settings | Section type |
| --- | --- | --- |
| Slider | Slides (image, two caption lines, link, text side left or right), speed, autoplay, autoplay speed, dots, arrows | **New** `slider`. The old `hero` has different fields |
| Slider banners | 2 banners (image, link, new tab) beside the slider | Part of `slider` |
| Features | 5 items (line-awesome icon, title, subtitle) | **New** `features`. The old `trust_badges` has a fixed icon list |
| Featured categories | Title, subtitle, 6 categories with a logo; a product tab per category | **New** `featured_categories` |
| Three-column full-width banners | Background image, 3 banners | **New** `banners` (style `full_width_3`) |
| Product tabs one | 4 tabs, each a product list | **New** `product_tabs` |
| Top brands | 12 brands (logo, link) | **New** `top_brands` (D4: now) |
| Flash sale | Title, a countdown campaign, 3 vertical product lists beside it | **New** `flash_sale` (D4: later) |
| Two-column banners | 2 banners | `banners` (style `columns_2`) |
| Product grid | 4 tabs over a grid | `product_grid`, reshaped to the template's tabs over a grid (D6) |
| Three-column banners | 3 banners | `banners` (style `columns_3`) |
| Product tabs two | Title, 4 tabs, vertical lists on the right | `product_tabs` (style `right`) |
| One-column banner | 1 banner | `banners` (style `columns_1`) |
| Blog | Title, latest posts | **New** `blog` (D4: later or never) |

A tab's products come from newest, best selling, on sale, a collection, a category, or recently viewed from the browser's storage (D6).

**The section set is the template's** (D6): `slider`, `features`, `featured_categories`, `banners`, `product_tabs`, `product_grid` and `top_brands`, plus `flash_sale` and `blog` once they are built. Our nine old types are removed: `hero`, `category_grid`, `collection_carousel`, `image_with_text`, `rich_text`, `trust_badges`, `help_strip` and `recently_viewed`, and `product_grid` in its old shape. The theme settings become version 2, with no conversion code: the demo store gets the new preset. `MAX_SECTIONS` goes from 12 to 16. The product page settings (`showRelated`, `specifications`) stay.

## 5. The bridge

In the template, `src/mock/index.ts` answers the legacy code's axios calls through an axios adapter. Here there is no axios (D2): the name `axios` points, in the build config, at a small wrapper whose `get`, `post`, `put` and `delete` hand each call to the bridge's handler for that route. The handler calls our `/api/*` (the storefront's existing proxy to `/v1/store/*`) with `fetch`, using the modules of §8, and turns the answer back into FleetCart's shape. The legacy code keeps calling its own routes, unchanged.

| Template request | Our endpoint |
| --- | --- |
| `GET /cart/items` | `GET /cart` |
| `POST /cart/items` | `POST /cart/lines` |
| `PUT /cart/items/{id}` | `PATCH /cart/lines/{variantId}` |
| `DELETE /cart/items/{id}` | `DELETE /cart/lines/{variantId}` |
| `DELETE /cart/clear` | one `DELETE` per line |
| `POST /cart/coupon`, `DELETE /cart/coupon` | `PUT /cart/code`, `DELETE /cart/code` |
| `POST /cart/shipping-method` | `PUT /cart/area`: the delivery charge follows the area |
| `POST /cart/taxes` | answered locally: we show no tax lines |
| `GET /products` (listing, with filters, sort, page, price range) | the search, category, collection or brand page endpoint, as JSON |
| `GET /suggestions` | the new cached suggestions endpoint: categories and products (D4, T1) |
| `POST /checkout` | `POST /checkout/orders`, after the phone code and Turnstile steps |
| `GET /countries/{c}/states` | the geography file the Area field uses |
| `storefront/featured-categories`, `tab-products`, `product-grid`, `vertical-products` | the listing endpoints, or the home page data sent with the HTML |
| `storefront/flash-sale-products` | none until the flash sale is built (D4: later) |
| `compare` | browser storage, then the product endpoint (D4, T3) |
| `account/wishlist` | the wishlist endpoints (D4, T2) |
| `account/reviews`, `account/notifications`, `subscribers` | none (D4: later or never). Their UI stays hidden |
| `DELETE /storefront/cookie-bar` | the consent cookie |

**Products sent with the page (D3).** The server puts the first page of a listing, and the first tab of each home product section, into `FleetCart.data`. When the template's code asks for those products, the bridge answers from that data with no network call. Other tabs, other pages and filter changes go to the API as usual. The first product photos are also preloaded with `<link rel="preload">` in the `<head>`.

`request.ts`'s job (session-dependent parts after load) is done by the bridge's `session.ts`: cart count, signed-in parts, and the account, order and thanks pages' data.

The wrapper offers exactly what the template uses (D2): `get`, `post`, `put` and `delete` with `params` and `signal`; `defaults.baseURL` and `defaults.headers.common`; `isAxiosError` and `isCancel`; answers as `{ data, status }`, and failures rejected with `error.response.{ data, status }` in FleetCart's `{ message, errors }` shape. Anything else the template calls fails loudly in a test.

## 6. Tokens

The template's CSS uses one theme colour (`--theme-primary`), Tailwind's neutral scale (688 uses), white, red (78 uses), and a few amber, green and blue. Its font is `--base-font-family`, and its corners are Tailwind's radii plus `--radius-default: 8px`. FleetCart lets a store change only the theme colour and the font, and the tokens follow that model (D7).

| Token | Preset value | How |
| --- | --- | --- |
| `colors.primary` | `#0068e1` | Feeds `--theme-primary`; the template already mixes its hover shade from it. The contrast check covers white on it and it on white (5.16 for the preset) |
| `font` | `poppins` | `poppins` or `system`. Poppins (Latin, weights 300–700) and Hind Siliguri (Bangla, weights 300–700) are self-hosted. The stack is `Poppins, "Hind Siliguri", sans-serif`, so Bangla letters are drawn in Hind Siliguri on every page, and its files load only when Bangla is on the page. `system` uses the phone's fonts and downloads none |
| `logoMediaId`, `faviconMediaId` | none | As today |

**Removed** (D7): `onPrimary`, `background`, `surface`, `text`, `accent` and `sale`; `radius`; `card.imageRatio`, `showCompareAt` and `showBrand`. The template's greys, reds, amber, green, blue, corners and card stay as it has them. The card is a square frame showing the whole photo, always shows the old price, and never shows the brand. Hind Siliguri's 300, 500 and 700 weights are added to the existing 400 and 600.

**Contrast (D7).** Our E2E requires zero axe violations on every page, and Lighthouse an accessibility score of 95. Three of the template's colour pairs fail WCAG AA (4.5:1):
- white on `red-500`: 3.81 (the discount badge on every card, and the counts on header icons);
- `neutral-400` text on white: 2.58 (the crossed-out old price, some small text; most of its 60 uses are icons, which axe doesn't check);
- `red-500` on `red-50`: 3.48 (the danger badge).

They are fixed in one place, the colour variables, not the markup:
- `--color-neutral-400` takes `neutral-500`'s value (4.74 on white);
- `--color-red-500` takes the lightest red that passes both on white and on `red-50`, between `red-600` and `red-700`.
- `--color-green-500` (found by the E2E's axe check on the order status badge: 2.11 on `green-50`) takes `green-700`'s value: 4.72 on `green-50`, 4.95 on white; `green-600` reaches only 3.1.

Both are listed as approved departures, and the pixel diff shows them.

**Colour format.** Tailwind 4 defines its colours in oklch. Only the theme colour is a stored hex value, and the other colours keep the template's own definitions, so they render exactly as in the template.

## 7. Features of both

### 7.1 Ours, which the template doesn't have

All are kept, built from the template's components (§2.2, §3):

- Bangla and English with the language prefix, the numerals setting, taka formatting and the language switch.
- SEO: canonical URLs, `hreflang`, Open Graph, JSON-LD, sitemaps, `noindex` rules.
- Page cache with cache tags. Pages carry no personal data; the bridge fills in session parts.
- Theme drafts, `/__preview`, and the admin's live preview.
- The Bangladesh checkout: mobile number first, the Area field, delivery charge by zone, the phone code, Turnstile, COD with its limit, SSLCommerz, advance payment, holiday mode, the checkout states, the idempotency key, saving incomplete orders for recovery.
- Tracking, cancel and returns; the SMS confirm link; the Meta checkout URL; the SSLCommerz return.
- The thank-you page's payment details.
- Order on WhatsApp, Buy now, the chat buttons.
- Consent, the Meta pixel and GA4, purchase events matched with the server's, and click attribution.
- The delivery, COD and returns box; recently viewed (as a home tab, like the template's demo).
- The announcement and holiday notice.
- Saved addresses with the Area field; Order again.
- "Did you mean" and Banglish search (core features: they show in the template's own blocks).
- In stock and On sale filters.
- Optional shopper accounts: with accounts off, the template's account links are hidden.
- Responsive images.

**Our UX patterns that go**, because the template has its own (rule 6):

- Load more, replaced by numbered pages.
- Quick add, replaced by "Choose options" going to the product page.
- The desktop mini-cart, replaced by the side cart drawer.
- The phone filters sheet and chips, replaced by the template's filter sidebar.
- The slim pinned header, replaced by the template's header.
- The tab bar, replaced by its bottom navigation.

### 7.2 The template's, which we don't have

"Backend" says what has to be added. What is built now, later or never is decided in D4.

| # | Feature | Backend |
| --- | --- | --- |
| T1 | Products in header search suggestions, and the category picker beside the field | A cached suggestions endpoint; a category filter on search |
| T2 | Wishlist (cards, product page, account page, header count) | A table, three account endpoints |
| T3 | Compare (cards, product page, page, bottom-nav item) | None: the list in the browser, products from the product endpoint |
| T4 | Ratings and reviews (stars, Reviews tab, account page) | Tables, moderation, an admin screen |
| T5 | Brands index, brand listing, Top Brands | Brands exist (the built-in brand attribute); a list endpoint, a route; logos (none today) |
| T6 | Mega menu (icons, image panels) and the primary menu | The category tree exists; menu settings in the theme |
| T7 | Flash sale with countdown | A promotion marked as flash sale, with its products |
| T8 | Newsletter popup and footer form | A subscribers table, consent, unsubscribe |
| T9 | Blog | Posts, categories, an admin editor |
| T10 | Product custom options (text, date, … priced per choice) | Options on cart lines and orders |
| T11 | Contact page with a form | Send to the store's email, with Turnstile |
| T12 | Categories index | None |
| T13 | Currency switcher | We sell in taka only |
| T14 | Password sign-in, register, reset, social login | Better Auth supports it; we chose codes (ADR 0020, 0022) |
| T15 | Account notifications and downloads | In-app notices; digital products |
| T16 | Product page sidebar: up-sells and a banner | Up-sell links per product; a banner setting |
| T17 | Cross-sells on the cart page | Cross-sell links per product |
| T18 | Grid or list view, items per page | A page-size parameter |
| T19 | Price slider | The result's price range (we have it) |
| T20 | Photo zoom and lightbox | None |
| T21 | Share links | None |
| T22 | Most searched keywords | A search log |
| T23 | Side cart drawer, bottom navigation, side menu, scroll to top | None |

### 7.3 Both have, done differently

| Feature | Template | Ours | Plan |
| --- | --- | --- | --- |
| Listing | Alpine draws the products from `GET /products` | Server-rendered | Template's; the first page's products come with the HTML (D3) |
| Product options | FleetCart variations (text, colour, image) | Options and variants by ID; colour dots by name | Template's pickers on our data |
| Cart | Coupon, shipping method, taxes | Promo code, delivery by area | Template's page; shipping method becomes the delivery note |
| Checkout | Country, state, city, zip, shipping method, gateways, create account | Phone, name, Area, address line, email per setting, COD or online, phone code | Template's layout and fields' look; our fields and rules |
| Order complete | Summary and thanks | Payment box, next steps | Template's page with our details in its panels |
| Sign in | Email and password | Code by email or SMS | Template's auth layout with our two steps |
| Account | Separate pages with a side menu | One page with tabs | Template's: a URL per page (D5) |
| Features vs trust badges | Free icon, title, subtitle | Fixed icons | Template's `features` |
| Footer | About, contact, social links, menus, payment icons, newsletter | Contact, categories, pages, business details, legal pages, ways to pay, language | Template's footer; business details and legal pages are required (phase-3-plan §3.11) and go in its columns |
| Cookie bar | OK only | Accept and Decline | Template's bar with our two buttons |

## 8. Client logic to extract first (rule 6)

From `themes/classic/scripts/`, into `apps/storefront/src/lib/client/` as DOM-free modules with tests. The old theme keeps passing its tests after this commit.

| Module | Logic, from |
| --- | --- |
| `api.ts` | Calls to `/api/*`, errors, retry, the idempotency key (`shop.ts`, `api-routes.test.ts`) |
| `cart.ts` | Lines, quantities, the code, the area; plural and money text (`cart.ts`, `cart-view.ts`, `card.ts`) |
| `checkout.ts` | Fields and rules, the phone code's state, price-changed and blocked states, the draft for recovery (`checkout.ts`) |
| `area.ts` | Searching the geography file by sound and spelling (`area-field.ts`) |
| `turnstile.ts` | Loading and token (`turnstile.ts`) |
| `order.ts`, `returns.ts`, `confirm.ts` | Tracking, cancel, returns, the SMS link (`order.ts`, `returns.ts`, `confirm.ts`) |
| `account.ts` | Sign-in by code, addresses, Order again (`account.ts`) |
| `recent.ts` | Recently viewed storage (`recent.ts`) |
| `events.ts`, `attribution.ts`, `consent.ts` | Pixel and GA4 events, attribution, the consent choice (`events.ts`, `attribution.ts`, `consent.ts`) |
| `meta.ts` | The Meta checkout URL's cart (`meta-cart.ts`, `meta-checkout.ts`) |
| `listing.ts` | Turning filters into the query and back (`listing.ts`, `shop.ts`) |

`header.ts`, `product.ts`, `quick-add.ts` and the DOM parts of the files above are not moved: their UI is replaced by the template's.

## 9. Deletions

- `apps/storefront/src/themes/classic/`: all of it (13 components, 9 sections, 12 templates, 24 scripts, `theme.css`), in the same commit that adds the template (§10, 1.2).
- `packages/shared/src/storefront/presets.ts`: the `fashion` and `grocery` presets. `THEME_PRESETS = ['general']`.
- The removed presets in:
  - the admin's new-store form and Theme screen, and their bn and en strings;
  - `apps/api/src/platform/routes.ts`;
  - `scripts/platform/commands.ts`, its test and its README example;
  - the demo catalog type;
  - core and API tests.
- The nine old section types (D6) and their editors in `apps/admin/src/components/theme/section-editor.tsx`, which is rewritten for the template's types; the tokens D7 removes (six colours, radius, card settings) and their admin editors; `RADII`, `RADIUS_CSS`, `IMAGE_RATIOS` and the colour pairs in `CONTRAST_PAIRS` beyond the primary colour's.
- Messages in `apps/storefront/src/i18n.ts` that only the old theme used. Every new key is added in **both** Bangla and English, in real Bangla.
- ADR 0035 is marked superseded. `design/storefront-redesign/` is removed (D12).
- `design/storefront-astro/` is removed once the visual check's report is done, as the last commit (D12).
- **Check:** `grep` for the old preset names, the old theme's component names and the class names only it used: zero hits outside migrations and ADRs.

## 10. Steps

### Step 1: the replacement

1. **Extract** the client logic (§8). The old theme still passes its tests.
2. **Copy** the template unchanged into `apps/storefront/src/themes/classic/`, deleting the old folder in the same commit:
   - the copy includes `legacy/`, `components/` and `layouts/`, but not `pages/`, `data/`, `mock/` or `public/media/`;
   - `legacy/` is excluded from Biome, so formatting never rewrites it.
3. **Build setup:**
   - Tailwind and Alpine in the storefront's Astro config, and `inlineStylesheets: 'auto'` (D8);
   - the template's browser libraries in the workspace catalog;
   - the axios wrapper and its alias (D2), with unit tests for every part of axios the template uses;
   - the bridge's skeleton;
   - the JavaScript budget check (D1): `expectScriptBudget` in `e2e/tests/helpers.ts` follows each script's imports, against one budget for every page.
4. **Wire the layout:** head (SEO, fonts, tokens as CSS variables, the preview listener), top nav, header and search, menus, side menu, side cart, bottom navigation, footer, consent, chat buttons, scroll to top. Every template takes the same props as today (`[...path].astro`), so `[...path].astro` and `lib/` change only where the new routes need it (D5).
5. **Wire the pages** in this order:
   - home and its sections;
   - listing and product;
   - cart, checkout and thanks;
   - track, confirm and Meta checkout;
   - account and sign-in;
   - static pages, 404 and store messages;
   - categories, brands, compare, contact and the wishlist (D4, D5).
6. **Settings:** every setting the admin edits must visibly work on the new theme:
   - the primary colour with its contrast check (D7);
   - the font (D7);
   - logo and favicon;
   - the announcement;
   - every section type: add, remove, reorder, edit;
   - `pages.product.showRelated` and `specifications`;
   - draft, `/__preview` and publish.

   The admin's live preview matches the storefront.
7. **Preset:** `presetTheme('general')` reproduces the template's home page. `defaultTheme()` returns it. The preset mechanism stays for future presets. The admin's preset picker, onboarding's `preset=`, the CLI and the demo seed accept only `general`.
8. **Demo store:** a migration in `packages/db/migrations` replaces every store's `theme` and `themeDraft` with the new preset (version 2), keeping the logo and favicon. Only the demo store exists, so there is no conversion of old sections (D6). It is tested against a theme saved with each old preset.
9. **Clean up** (§9), Bangla for every new message, and the grep check.

### Step 2: faster page changes, with no framework

- **Speculation Rules** (D10): prefetch same-store links at `moderate` eagerness, and prerender them at `conservative`, for cacheable pages only: home, products, categories, collections, brands, static pages, contact. Never for `/api/*`, cart, checkout, account, track, confirm, compare, `/__preview` or `/orders/*`.
- **While a page is prerendering** (`document.prerendering`): no analytics, pixel, attribution or consent side effects, and none of the bridge's session requests (cart, signed-in shopper). They run on `prerenderingchange`.
- **View transitions:** none (D9).
- **Browsers without support** work exactly as before. No `<ClientRouter />`.

## 11. Checks and documents

- **CI checks:**
  - `pnpm check`;
  - `pnpm build`;
  - `pnpm --filter @managemind/sdk generate` with no diff;
  - `scripts/bundle-size.mjs`.
- **JavaScript budget per page** (D1): 80 KB on every page, gzipped and cold, counting every file a page's scripts import. Each page's number goes in the report.
- **E2E:** the full suite against local Workers (README: "Run the smoke test against local Workers"):
  - the selectors are updated to the new markup;
  - no flow is deleted and no assertion weakened, so every flow that passes today passes after;
  - a flow that tests a pattern the template replaces (Load more, quick add, the slim bar, the mini-cart) is rewritten as the template's equivalent, and the report lists each one.
- **Lighthouse:** the same pages and limits (LCP 2.5 s, CLS 0.1, TBT 200 ms, accessibility 95).
- **Visual check:**
  - a separate local store, `fleetcart`, is loaded with the template's sample content by a local-only fixture script (D11): the same products, texts and images;
  - the original template and the wired theme are screenshotted at 1440 px and 390 px for every page the template has;
  - the screenshots go side by side, with a pixel diff, in `docs/phases/theme-replacement-report.md`: one composite per page and width (template | ours | diff, half scale, WebP) in `docs/phases/theme-replacement-report/`; full-size shots stay out of git (D11);
  - a difference not caused by content is a bug. Taka instead of dollars, and features D4 leaves for later or never, count as content and are listed.
- **Bangla:** screenshots of home, product and checkout in bn at 390 px.
- **Documents:**
  - a new ADR, "The storefront theme is replaced with the FleetCart template", superseding ADR 0035. It records the rules, the token and section mapping, the migration and the "Designed by the agent" list;
  - README and phase docs are updated only where they name the removed presets.
- **Delivery:** at the end, three lists:
  - "Designed by the agent, not in the template";
  - data the design shows that the API doesn't provide;
  - every departure from the template's code with its reason (there should be none beyond rule 2).

## 12. Decisions

- **D1. The JavaScript budget is raised to fit the template** (owner, Dec 9; Q1, option 1). The template's code is loaded as it is: nothing is deferred or split to save bytes.
  - **The budget:** one number, 80 KB on every store page, gzipped, measured cold (owner: one number, not one per page kind). It is checked on every page the E2E visits. The product page, the heaviest, is expected at about 75 KB.
  - **How it is measured:** every script on the page *and every file those scripts import*, as §1's numbers are. Today's `expectScriptBudget` counts only the `<script>` tags themselves, which would miss Alpine and the template's shared chunks. It is fixed in step 1.3, before any template page is wired.
  - **The deciding test stays Lighthouse:** LCP 2.5 s, CLS 0.1 and TBT 200 ms on the preview, unchanged. The byte budget only catches growth.
  - **If a page fails Lighthouse:** the first remedy is loading the template's heavy libraries on first use (the lightbox on the first tap on a photo, the zoom on desktop only, the price slider when the filters open). That changes the template's code, so it is proposed to the owner first, not applied silently (rule 2).
  - phase-3-plan §8's 50 KB and the ADR record the change.

- **D2. axios is replaced by a small wrapper, at build time** (owner, Dec 9; Q2, option 1). The build config points the name `axios` at our module, about 1 KB, so the template's files stay unchanged. The wrapper hands each call straight to the bridge (§5); there is no axios adapter. It saves about 22 KB per page, which D1's 80 KB assumes: with real axios the product page would be about 97 KB.

- **D3. The first products come with the page; Alpine draws them** (owner, Dec 9; Q3, option 2). In the template, listings and every home product section show placeholder cards, then fetch their products once Alpine starts. Here, the first page of a listing and the first tab of each home section are sent in the page as data (`FleetCart.data`), and the bridge answers the template's first request from it, so:
  - the template's code and markup are unchanged, and Alpine draws the same cards;
  - the HTML stays cacheable, with no uncached API call per view (about six per home view otherwise);
  - the first product photos are preloaded in the `<head>`, so they download while the JavaScript loads.

  Without JavaScript, listings and home sections show no products, as in the template. There is no `<noscript>` fallback; the sitemap covers crawlers. If the category page misses Lighthouse's 2.5 s LCP on the preview, drawing the first cards on the server (Q3's option 3) is proposed to the owner as the fix.

- **D4. Which of the template's features are built** (owner, Dec 9; Q4, the recommended split). The rest keep their UI hidden; the visual check lists them as content differences.
  - **Now, no backend:** T3 compare (browser storage), T12 categories index, T19 price slider, T20 zoom and lightbox, T21 share links, T23 side cart, bottom navigation, side menu, scroll to top.
  - **Now, small backend:** T1 product suggestions (a cached endpoint) and the category picker (a category filter on search); T5 brands (a list endpoint, `/brands` and `/brands/{slug}`, a logo per brand value with its admin picker); T6 the primary menu and the mega menu's icon and panel image per top-level category (theme settings and their admin editor); T11 the contact form (to the store's email, Turnstile, rate limit); T16's sidebar banner (a theme setting); T18 list view and items per page.
  - **Now, medium backend:** T2 wishlist (a table, three account endpoints, the account page, the header count; a guest is sent to sign in; hidden when accounts are off).
  - **Later, each its own plan after the switch:** T4 ratings and reviews, T7 flash sale, T8 newsletter, T9 blog (later or never), T16's up-sells, T17 cross-sells, T22 most searched keywords. T16's up-sells and T17 were built on Dec 12 at the owner's request, with colour options and category pictures and banners (report §4).
  - **Never:** T10 custom options, T13 currency switcher, T14 passwords and social login (the template's login and register screens run our sign-in by code), T15 account notifications and downloads.

- **D5. New routes and templates** (owner, Dec 9; Q5, as recommended). Path segments stay English in both languages, under the language prefix, with `hreflang`. The contract grows from 12 templates to 16: `Categories`, `Brands`, `Contact` and `Compare` are new; `Listing` gets a brand mode; `Account` takes a `tab`.

  | URL | Kind | Cached / indexed | Needs |
  | --- | --- | --- | --- |
  | `/categories` | `categories` | yes / yes | The layout's category tree |
  | `/brands` | `brands` | yes / yes | `/v1/store/pages/brands` |
  | `/brands/{slug}` | `brand` (slug) | yes / yes | Brand slugs: a slug per brand value per language, old slugs redirect as products' do; a `brands` sitemap part; cache tags |
  | `/contact` | `contact` | yes / yes | The layout's contact details; `POST /api/contact` |
  | `/compare` | shell | shell / no | Browser storage and the product endpoint |
  | `/account` | shell | shell / no | Signed out: the template's login card with our sign-in by code. Signed in: the dashboard |
  | `/account/orders`, `/account/addresses`, `/account/profile` | shells | shell / no | Existing endpoints |
  | `/account/orders/{number}` | shell | shell / no | A new endpoint for one of the shopper's own orders, in the template's order view; account order cards open it instead of tracking |
  | `/account/wishlist` | shell | shell / no | The wishlist endpoints (D4) |

  Not added: `/login`, `/register` and `/password/reset` (sign-up and sign-in are one screen by code; the template's register page and "Create account" link go unused, on the "Designed by the agent" list), tag listings (tags link to `/search?q=`), the blog. `robots.txt` disallows `/compare` and `/account/*`; `/categories`, `/brands` and `/contact` go in the sitemap's `pages` part.

- **D6. The home sections are the template's set** (owner, Dec 9; Q6, option 2 with 2a). The schema becomes version 2 with the template's types only (§4), and the admin's section editor is rewritten for them. Where the old types' uses go:
  - hero → `slider`, its text as the slide's captions;
  - image with text → `banners`, with the text in the image, as FleetCart does;
  - collection carousel → collections as a tab source;
  - category grid → `featured_categories`;
  - trust badges → `features`;
  - help strip → the store's WhatsApp and phone on the contact page and in the footer;
  - recently viewed → a tab source;
  - rich text → dropped: the template has no free text block; text goes in store pages.

  Tab sources: newest, best selling, on sale, a collection, a category, recently viewed. `MAX_SECTIONS` is 16.

- **D7. Tokens, contrast and fonts** (owner, Dec 9; Q7, as recommended).
  - **Tokens (M1):** only the primary colour, the font, the logo and the favicon are editable, as in FleetCart. The other six colours, the radius and the card settings are removed; the template's own values stay fixed.
  - **Contrast (C2):** the three failing pairs are fixed by changing two colour variables (`neutral-400` and `red-500`) to the smallest shade that passes, without touching the markup. They are listed as approved departures. axe's contrast rule stays on.
  - **Fonts:** self-hosted Poppins for Latin and Hind Siliguri for Bangla, matched per character by the font stack, weights 300–700. The font setting is `poppins` (preset) or `system`.

- **D8. The CSS is one cached file** (owner, Dec 9; Q8). `inlineStylesheets` goes from `'always'` to `'auto'`: the template's `app.css` (41–47 KB gzipped) becomes a file under `/_astro/`, cached permanently, and only tiny page-specific CSS stays inline. A shopper downloads it once instead of with every page, and pages in the edge cache and in prerendering are about 41 KB lighter. The cost is one more request before the first page paints, about one round trip on a cold visit. If Lighthouse on the preview shows it pushing a page past 2.5 s LCP, the owner is asked before switching back. phase-3-plan §8's "CSS goes into each page" is updated by the ADR.

- **D9. No view transitions** (owner, Dec 10; Q9, option 1). The template has no page transitions, and adding them would be motion it doesn't have. A plain fade (`@view-transition { navigation: auto; }`, CSS only) can be proposed later as a separate change.

- **D10. Speculation Rules: prefetch at `moderate`, prerender at `conservative`** (owner, Dec 10; Q10, option 2). Hovering or lingering on a link fetches only its HTML, one request that is usually a page-cache hit. The full prerender starts only as a tap begins, so it is almost never wasted. Only cacheable pages, as listed in Step 2. Every request, cached or not, runs the storefront Worker (free plan: 100,000 a day), and so do `/media/*` photos; only `/_astro/*` files are free. So the analytics, pixel, attribution and consent side effects, and the bridge's uncached session requests, all wait until a prerendered page is shown. Moving prerender to `moderate` is a one-word change once real traffic shows the cost.

- **D11. The visual check's fixture** (owner, Dec 10; Q11, as recommended).
  - **The fixture:** a local-only script (`scripts/demo/fleetcart-fixture.ts`, never run in CI, on previews or in production) creates a separate local store, `fleetcart`, from the template's `src/data/*.json` and `public/media/`. The regular demo store and its E2E data are untouched. The images go into local R2, one file each at its original size.
  - **The original side:** the template's own build, with its fake backend, run from a scratch copy, so `TEMPLATE_PATH` stays untouched. If Google Fonts can't be reached, that copy gets the same Poppins files locally.
  - **The screenshots:** Playwright at 1440 px and 390 px, for every page both have. Animations are paused, sliders sit on their first slide, and countdowns are frozen.
  - **The diff:** pixelmatch, with every difference sorted as a bug or as content. Content differences are listed:
    - taka prices instead of dollars;
    - the areas of features hidden by D4, which are masked;
    - D7's two colour fixes.
  - **Where the images go:** composites in the repo (about 40 images, about 10 MB); full-size shots out of git, available on request. FleetCart's demo photos appear in the composites; the repository is private.

- **D12. Both design folders are removed** (owner, Dec 10; Q12). `design/storefront-redesign/` (the old boards) goes with the old theme. `design/storefront-astro/` (the template) stays as the reference until the visual check's report is done, then goes in the last commit. Git history keeps both.
- **D13. The licence covers this use** (owner, Dec 10; Q13). The owner confirmed the FleetCart licence covers the template's use across the platform's stores.
