# Storefront template plan: the FleetCart template replaces the `classic` theme

- Status: **Draft, waiting for the owner's answers to §11.** Nothing is built yet.
- Date: 2026-12-09
- Branch: `storefront/fleetcart`. Everything is built there and merged in one go, so shoppers never see half of each theme.
- Template: `design/storefront-astro/` (commit `bc6dcfe`). It is a static Astro port of the FleetCart storefront: its Blade views turned into `.astro` components, its CSS and Alpine.js code copied unchanged into `src/legacy/`, and a fake backend (`src/mock/`) that answers FleetCart's requests in the browser from demo JSON.
- Replaces: the `classic` theme in `apps/storefront/src/themes/classic/` and the redesign it follows ([ADR 0035](../adr/0035-storefront-redesign.md), `design/storefront-redesign/`). A new ADR 0036 records the switch once this plan is approved.

## Goal

The storefront looks and behaves exactly like the template: the same markup, CSS, animations, drawers, menus and Alpine components. Underneath, it is wired to our API, our URLs, our languages and our caching.

The owner's rules for this work:

1. **The UI/UX is the template's, exactly.** We don't restyle the template, and we don't carry the old look into it.
2. **Replace, don't edit.** The old theme folder is deleted, not reworked. No file, class or script of the old theme survives. New pages that the template doesn't have (order tracking, for example) are built from the template's own components and CSS.
3. **One preset.** `general` is the only preset of the `classic` theme. `fashion` and `grocery` go.
4. **Features: the best of both.** Where we have something good that the template lacks, we keep it, drawn in the template's style. Where the template has something good that we lack, we add it, building the backend where it needs one. Neither side wins by default; §3 decides each feature.

## 1. What exists today

### 1.1 The template

- About 1,900 files: 1,287 demo images (70 MB) in `public/media/`, 140 product-page JSON files, 22 language files, and about 400 source files.
- **Pages:** home; shop, category, brand and tag listings; product; cart; checkout and order complete; login, register and password reset; account (dashboard, orders, order view, downloads, wishlist, notifications, reviews, addresses, profile); blog (posts, post, category, tag); brands; categories; compare; contact; CMS pages; 404.
- **Browser libraries:** Alpine.js (with collapse), axios, lodash-es, embla-carousel (with autoplay), glightbox, drift-zoom, noUiSlider, toastify-js, line-awesome icon font, Tailwind CSS 4 (with typography), blueimp-md5.
- **How it gets data:** pages render from `src/data/*.json` at build time. In the browser, the legacy JavaScript calls FleetCart's Laravel routes through axios (`/cart/items`, `/products`, `/suggestions`, `/checkout`, `/compare/products`, `/account/wishlist/products`, …), and `src/mock/index.ts` answers them with an axios adapter. `src/mock/request.ts` also patches the page after load with what Laravel would have rendered from the session (cart count, signed-in parts, the order complete page).
- **Measured** (its own build, Dec 9), per page, gzipped:
  - JavaScript: about 200 KB, of which about 120 KB is the mock and demo data. Without them, about 80 KB on most pages and about 100 KB on the product page. axios alone is 21 KB, Alpine 19 KB.
  - CSS: 41 KB (`app.css`), plus a 23 KB stylesheet on some pages, plus the line-awesome font.
  - Fonts: Poppins from Google Fonts, which has no Bangla letters.

### 1.2 Our storefront

`apps/storefront` has two layers:

- **The Worker's own code, which stays:** `middleware.ts`, `lib/routing.ts` (hosts, redirects, language prefix), `pages/[...path].astro` (parses the path, makes one API call for the page and the layout, then hands the data to the theme), the `/api/*` proxy to the API Worker, `/media/*` from R2, feeds, sitemaps, `robots.txt`, the SSLCommerz return, cache tags and purges, draft previews, Sentry, and the store status pages (`layouts/StoreMessage.astro`). This is what connects any theme to our backend. It changes only where §6 says so.
- **The theme, which is replaced:** `themes/classic/`, which holds 13 components, 9 home sections, 12 page templates, 24 scripts and `theme.css`. It is all deleted.

Settings that every theme depends on live in `packages/shared/src/storefront/theme.ts` (the schema) and `presets.ts` (the three presets). They are used by the admin's Theme screen, onboarding, the `tenant:create` CLI, the demo seed and tests.

## 2. Pages and URLs

We keep our URLs. They are in sitemaps, feeds, Meta's catalog, SMS links and shoppers' bookmarks. Only the template's `route()` helper changes, so its links point at ours. The language prefix stays (`/en/...` on a Bangla store, `/bn/...` on an English one).

| Template page | Template URL | Our URL | Plan |
| --- | --- | --- | --- |
| Home | `/` | `/` | Template page |
| Shop and search | `/products?query=…` | `/search?q=…` | Template listing page |
| Category listing | `/categories/{slug}/products` | `/categories/{slug}` | Template listing page |
| Collection listing | none | `/collections/{slug}` | Template listing page. The template has no collections; they use the same listing |
| Brand listing | `/brands/{slug}/products` | **new** `/brands/{slug}` | Template listing page; a new route kind (§3.2, item T5) |
| Tag listing | `/tags/{slug}/products` | none | Tags link to `/search?q={tag}`; no new route |
| Categories index | `/categories` | **new** `/categories` | Template page, from the layout's category tree |
| Brands index | `/brands` | **new** `/brands` | Template page (item T5) |
| Product | `/products/{slug}` | `/products/{slug}` | Template page |
| Cart | `/cart` | `/cart` | Template page |
| Checkout | `/checkout` | `/checkout` | Template page, with our fields (§3.3, item B4) |
| Order complete | `/checkout/complete` | `/orders/thanks` | Template page, with our payment box (§3.3, item B5) |
| Login, register, password reset | `/login`, `/register`, `/password/reset` | `/account` (signed out) | Template's auth layout, with our sign-in by code (item B6) |
| Account pages | `/account`, `/account/orders`, … | `/account`, **new** `/account/orders`, `/account/addresses`, `/account/profile`, `/account/wishlist` | Template's account layout and side menu; each tab gets its own URL, as in the template |
| Compare | `/compare` | **new** `/compare` | Template page (item T3) |
| Contact | `/contact` | **new** `/contact` | Template page (item T11) |
| CMS page | `/{slug}` | `/pages/{slug}` | Template page |
| Blog | `/blog/...` | none | Item T9 |
| 404 | any | any | Template page |
| none | none | `/track` | **Ours only**, in the template's style (item O7) |
| none | none | `/c` (SMS confirm link) | **Ours only**, in the template's style |
| none | none | `/checkout/meta` | **Ours only**, no UI of its own: it fills the cart, then goes to checkout |
| none | none | `/orders/pay/return` | **Ours only**, Worker code, no UI |

New shell routes (`/categories`, `/brands`, `/compare`, `/contact`, the account tabs) are added to `SHELL_PATHS` or the route parser in `packages/shared/src/storefront/urls.ts`, with their sitemap and `robots.txt` rules.

## 3. Differences between the two

### 3.1 What we have that the template doesn't

Every item is kept unless it says otherwise. "Template style" means built from the template's own components (`Panel`, `Badge`, `Tabs`, its form fields, buttons and colours), with no styles of its own.

| # | Feature | Where it is today | Plan |
| --- | --- | --- | --- |
| O1 | Bangla and English, with a language prefix, Bangla digits, Bangla money format and `hreflang` | `i18n.ts`, `lib/format.ts`, routing | Keep. The template's language files get a Bangla copy (§5). Its language dropdown switches bn/en |
| O2 | Taka only, formatted per language | `lib/format.ts` | Keep. The template's currency switcher goes (T13) |
| O3 | SEO: canonical URLs, `hreflang`, Product, Breadcrumb and Organization JSON-LD, sitemaps, `noindex` on shopper pages and previews | `lib/seo.ts`, pages | Keep, in the template's `<head>` |
| O4 | Page cache with cache tags and purges | `lib/cache.ts`, `[...path].astro` | Keep. Pages stay free of personal data. Session-dependent parts are filled in by the browser, as the template's `request.ts` does |
| O5 | Theme drafts and a live preview in the admin, with colours sent by `postMessage` | `Layout.astro`, admin Theme screen | Keep. The preview listens for the template's CSS variables (`--theme-primary`, font) |
| O6 | Checkout for Bangladesh: mobile number first, the searchable Area field (division, district, thana), delivery charge by zone, a code to the phone (OTP dialog with resend countdown), Turnstile, COD with a limit, SSLCommerz online payment, advance payment for flagged orders, holiday mode, price-changed and blocked states, an idempotency key, saving incomplete orders for recovery | `templates/Checkout.astro`, `scripts/checkout.ts`, `AreaField.astro` | Keep all the behaviour, in the template's checkout layout (B4) |
| O7 | Order tracking: find by number and phone, status line, parcels with courier links, cancel before confirmation, returns with photos | `templates/Track.astro`, `scripts/order.ts`, `scripts/returns.ts` | Keep. A new page in the template's style, from its order view (`account/orders/view`) and `OrdersTable` |
| O8 | The SMS link to confirm or cancel a COD order | `templates/Confirm.astro` | Keep, in the template's style |
| O9 | Meta Shops checkout URL | `templates/MetaCheckout.astro` | Keep (no UI) |
| O10 | Thank-you page details: what to pay and when, Pay now for a pending online payment, Copy order number, Track your order, "Order faster next time" | `templates/Thanks.astro` | Keep, inside the template's order complete page (B5) |
| O11 | Order on WhatsApp (product and cart), floating WhatsApp and Messenger chat buttons, the help strip | `Layout.astro`, product and cart pages | Keep. WhatsApp order buttons sit with the template's buttons. The chat buttons sit above the template's scroll-to-top button. The help strip section goes (the template has no such section); its WhatsApp and phone links move to the contact page and the footer |
| O12 | Cookie consent that gates the Meta pixel and GA4, with purchase events deduplicated with the server, and click attribution (UTM, `fbclid`) | `scripts/consent.ts`, `events.ts`, `attribution.ts`, `meta-cart.ts` | Keep the behaviour. The template's cookie bar becomes the consent banner, with Accept and Decline |
| O13 | Buy now (add, then checkout) | product page | Keep, as a second template button beside Add to cart |
| O14 | Delivery, COD and return-window box on the product page and cart, from the store's facts | product and cart pages | Keep, in the product page's right column where the template shows its features list |
| O15 | Recently viewed (browser storage) | `scripts/recent.ts`, home section | Keep. It becomes a tab of the home page's product tabs, as in the template's demo (its second tab block has "Recently viewed") |
| O16 | Announcement bar and holiday notice | `Header.astro` | Keep, in the template's top nav where its welcome text is |
| O17 | Quick add for products with options | `QuickAdd.astro` | **Drop.** The template's card sends products with options to the product page. That is the template's UX |
| O18 | Load more with place restore, quick filter chips, one-tap price ranges, applied-filter chips, greyed zero counts | `ShopPage.astro`, `scripts/listing.ts` | **Drop the UI; keep the data.** The template's numbered pagination, price slider and filter sidebar are used. The In stock and On sale filters are kept as two more filter blocks in the template's sidebar style |
| O19 | Did you mean, and Banglish search (sound keys) | core search | Keep: they are core features. "Did you mean" shows in the template's empty-results block |
| O20 | Pages that work without JavaScript (forms, links, Load more) | throughout | **Partly lost.** The template needs Alpine. The listing's first page and the product page are rendered on the server so products show without scripts (§6.4); cart and checkout need scripts, as in the template |
| O21 | Saved addresses with the Area field, Make default and Undo after delete | `templates/Account.astro` | Keep, in the template's address book page |
| O22 | Order again from the account | `scripts/account.ts` | Keep, as a button in the template's order view |
| O23 | Store status pages: maintenance, closed, not found, busy | `layouts/StoreMessage.astro` | Keep (Worker code, not the theme) |
| O24 | Responsive images from R2 with `srcset` | `Img.astro` | Keep. The template's `<img>` tags get our `srcset` and sizes |
| O25 | Shopper accounts are optional per store | layout `shop.accounts` | Keep. With accounts off, the template's account links, wishlist and bottom-nav Account item are hidden |

### 3.2 What the template has that we don't

"Backend" says what the API, core or database must gain. A recommendation is given for each; Q1 asks the owner to confirm them.

| # | Feature | Backend needed | Recommendation |
| --- | --- | --- | --- |
| T1 | Header search suggestions with products, and a category picker beside the field | A cached suggestions endpoint (ADR 0035's DECISIONS item 5), and a category filter on search | **Build now.** It's in the header of every page |
| T2 | Wishlist (heart on cards and product page, account page, header count) | Table `shopper_wishlist`, three account endpoints, RLS, admin nothing | **Build now.** Small, and it needs a signed-in shopper, like the template |
| T3 | Compare (cards and product page, compare page, bottom-nav item) | None: the list is kept in the browser, and the products are read from the product page endpoint the storefront already proxies | **Build now**, browser-only |
| T4 | Product ratings and reviews (stars on cards, Reviews tab, account reviews page) | Tables for reviews and their moderation, shopper and admin endpoints, an admin screen, cache purges | **Later**, as its own plan. Until then, stars, the Reviews tab and the account Reviews page are hidden |
| T5 | Brands: index page, brand listing, Top Brands home section | Brands already exist (the built-in brand attribute). Needs: a brands list endpoint, a brand route, and brand logos (the attribute has no images) | **Build now.** Without logos, Top Brands shows brand names in the same tiles; a logo per brand value can follow |
| T6 | Mega menu (category menu with icons and fluid or dropdown panels) and a primary menu | Category menu: from the category tree we have (no icons). Primary menu: a list of links in the theme settings | **Build now**, with the primary menu in the theme settings (§4) |
| T7 | Flash sale section with countdown | Promotions have start and end dates (ADR 0021). Needs: a promotion marked for the flash sale, its products and its end date in the home data | **Later.** The section is in the theme settings only once the data exists |
| T8 | Newsletter (popup and footer form) | Subscribers table, consent wording, unsubscribe, export | **Later.** Hidden until built |
| T9 | Blog | Posts, categories, tags, an admin editor | **Later, or never.** Store pages cover most uses. Hidden |
| T10 | Product custom options (text, date, checkbox, … priced per choice) | Options on cart lines and orders, pricing, admin | **Not planned.** Hidden |
| T11 | Contact page with a form | Send the message to the store's email (Turnstile, rate limit) | **Build now.** The page shows the store's address, phone, email and WhatsApp |
| T12 | Categories index page | None (the layout has the tree) | **Build now** |
| T13 | Currency switcher | None | **Drop.** Taka only |
| T14 | Password sign-in, register, password reset, social login | Better Auth supports it | **Drop.** We sign in with a code by email or SMS (ADR 0020, 0022). The template's auth pages are kept for the look |
| T15 | Account notifications (bell, poll) and downloads | In-app notices; digital products | **Drop.** Our notices go by SMS, WhatsApp and email; we sell no files |
| T16 | Product page sidebar: up-sells and a banner | Up-sell links per product | **Banner now** (theme setting). **Up-sells later**; until then, the related products fill the sidebar |
| T17 | Cross-sells on the cart page | Cross-sell links per product | **Later.** Hidden |
| T18 | Grid and list view on listings, per-page choice | Per-page size in the listing query | **Build now** (a small API parameter) |
| T19 | Price slider on listings | The price range of the result: we have price ranges | **Build now** from our facet data |
| T20 | Image zoom and lightbox on product photos | None | **Build now** (template code) |
| T21 | Share links on the product page | None | **Build now** (template code) |
| T22 | Most searched keywords under the search field | A search log | **Later.** Hidden |
| T23 | Side cart drawer, mobile bottom navigation, sidebar menu, scroll to top | None | **Build now.** They replace our mini-cart panel, tab bar and menu |
| T24 | Home sections: slider with banners, features, featured categories with product tabs, banners in 1, 2 and 3 columns, product tabs, product grid with tabs, vertical product lists | Theme settings for each (§4) and the products each lists (collections, newest, recently viewed) | **Build now** |

### 3.3 Things both have, done differently

| # | Feature | Template | Ours | Plan |
| --- | --- | --- | --- | --- |
| B1 | Listing | Filters sidebar, price slider, sort, per page, grid or list, numbered pages, rendered by Alpine from `GET /products` | Server-rendered, filters as links, Load more | Template UI. The bridge answers `GET /products` from our search endpoint. The first page comes with the HTML (§6.4) |
| B2 | Product options | FleetCart variations (text, colour, image types) and variants by `uid` | Options and variants by ID; colours from a swatch table by name | Template pickers. Colour options show swatches from our swatch table |
| B3 | Cart | Coupon, shipping method, taxes | Promo code, delivery charge by area | Template cart page. The shipping-method block becomes the delivery note (charge by area); taxes are hidden |
| B4 | Checkout | Contact, billing and shipping addresses (country, state, city, zip), shipping method, payment gateways, create account, order note, terms | Mobile number, name, Area field, address line, optional email, note, COD or online, terms, OTP, Turnstile | Template layout and fields' look; our fields and rules. Country, state, city and zip become the Area field and the address line. "Create an account" goes: a shopper signs in with a code |
| B5 | Order complete | Order summary and a thank-you | Payment box, next steps, Track, Copy | Template page with our details added in its panels |
| B6 | Sign in | Email and password | Code by email or SMS | Template's auth layout, with an email-or-phone field, then a code field |
| B7 | Account | Dashboard, orders, addresses, profile, … | Orders, addresses, details on one page | Template's account layout and menu, a URL per tab (§2) |
| B8 | Trust badges | Features strip (icon, title, subtitle) | Trust badges (icon, title, text) | Template's features section. Stores' badges move into it (§4.3) |
| B9 | Hero | Slider with captions and two banners beside it | Slides with heading, buttons, and up to two tiles | Template's slider and banners. Stores' slides and tiles move into them (§4.3) |
| B10 | Footer | About text, contact, social links, menus, payment icons, newsletter | Contact, Shop, Help, business details, legal pages, ways to pay, language | Template footer. Its menus are filled from our categories and pages; business details and legal pages stay (they are required, phase-3-plan §3.11) |
| B11 | Cookie bar | A notice with OK | Consent with Accept and Decline | Template bar with our two buttons (O12) |
| B12 | Fonts | Poppins from Google Fonts | System font or self-hosted Hind Siliguri | Self-hosted Poppins for Latin and Hind Siliguri for Bangla, chosen per language (§5) |
| B13 | Colours | One theme colour | Seven colours with contrast checks | Template: one theme colour. Our other six colour settings go. The contrast check stays for white on the theme colour |
| B14 | Icons | line-awesome font and Lucide SVGs | Inline SVGs | Template's |

## 4. Theme settings and the one preset

### 4.1 The schema

`packages/shared/src/storefront/theme.ts` gets version 2 of the theme settings, shaped after the template:

- `name: 'classic'`, `preset: 'general'` (the only value).
- **Tokens:** theme colour, font (`auto` picks Poppins or Hind Siliguri by language, or `system`), logo, favicon.
- **Header:** the announcement (O16), the primary menu (a list of links: label in each language and a `themeLink`), whether the category menu is shown.
- **Footer:** about text, social links, two link menus.
- **Home sections**, each with the template's own settings:
  - `slider`: up to 5 slides (image, two caption lines, link, text side), speed, autoplay, dots, arrows;
  - `slider_banners`: up to 2 images with links, beside the slider;
  - `features`: up to 5 items (a line-awesome icon from a fixed list, title, subtitle);
  - `featured_categories`: up to 6 categories, each with its own product tab;
  - `banners`: 1, 2 or 3 columns (image and link each), or the 3-column full-width style;
  - `product_tabs`: up to 4 tabs, each newest, a collection, a category or recently viewed, in the template's two styles (tabs above, or tabs on the right with vertical lists);
  - `product_grid`: tabs over a grid;
  - `top_brands`: brand values (T5).
  - Flash sale, blog and newsletter sections come with their features (T7, T8, T9).
- **Pages:** the product page's sidebar banner (T16), related products on or off.

`themeMediaIds` and `themeLinkTargets` cover the new sections, so the page API still resolves images and links.

### 4.2 The `general` preset

`presets.ts` keeps one preset, `general`, in the template's home order: slider with two banners, features, featured categories, 3-column full-width banners, product tabs (newest and collections), top brands, 2-column banners, product grid, 3-column banners, product tabs with recently viewed, 1-column banner. Image sections start empty and are hidden until the store picks images, so a new store shows no broken tiles. The theme colour is the template's `#0068e1`.

`THEME_PRESETS` becomes `['general']`. Its other users change with it: the admin's new-store form and Theme screen (no preset picker; "Reset to the general preset" stays), onboarding (`tenancy/service.ts`), the `tenant:create` CLI (`preset=` accepts only `general`), the demo seed (`scripts/demo/catalog.ts`), the SDK, and the tests that name `fashion` or `grocery`.

### 4.3 Existing stores

The schema's own comment says older settings are migrated in code. A version 1 theme is read as version 2:

- the primary colour, logo, favicon and announcement are kept;
- hero slides become slider slides, hero tiles become slider banners, trust badges become features, a category grid becomes featured categories, product grids become product tabs;
- the other sections (rich text, image with text, help strip, collection carousel) and colours are dropped, because the template has nothing to draw them with;
- both the published theme and the draft are converted, and the next save writes version 2.

Stores that used `fashion` or `grocery` become `general` with their own colour and images. Q3 asks the owner to accept this.

### 4.4 The admin's Theme screen

Its section editor is rewritten for the new sections and settings. The live preview sends the template's CSS variables. The colour editor keeps one colour.

## 5. Language and fonts

- The template's 22 language files (`src/lang/`) are cut down to the keys the kept pages use, then get a Bangla copy, reviewed like our other Bangla text. `trans()` reads the page's language. Our own pages (O6–O10) add their keys to the same files.
- Plurals use both forms, as the old theme's scripts did (ADR 0035, step 5).
- Numbers and money go through our `lib/format.ts` (Bangla digits where the store chose them).
- Fonts are self-hosted from the storefront's `/fonts/` (no Google Fonts request): Poppins (Latin) for English pages, Hind Siliguri (Bangla and Latin) for Bangla pages. Only `woff2`, only the weights the CSS uses.
- The template's RTL support stays in its CSS but is never switched on (we have no right-to-left language).

## 6. How it is built

### 6.1 The new theme folder

```
apps/storefront/src/themes/classic/
  legacy/        the template's src/legacy: CSS, TypeScript, Alpine components, icons; unchanged
  components/    the template's src/components, with our data in their props
  layouts/       Layout, CheckoutLayout, AccountLayout, AuthLayout
  templates/     one per page kind, as [...path].astro expects (Home, Listing, Product, Cart, …)
  adapters/      our API's data turned into the shapes the template's markup and JS expect
  bridge/        the axios adapter that replaces src/mock (§6.3)
  lang/          bn.json and en.json
  lib/           the template's trans(), route(), money and icon helpers, over our data and URLs
  index.ts       the templates, by page kind
```

- `legacy/` stays byte-for-byte as in the template, except the `@source` line in `css/app.css`, which points Tailwind at our folder. It is excluded from Biome, so formatting never rewrites it, and from our TypeScript strictness where it differs.
- The template's `src/pages/` are not copied. Each becomes a template under `templates/`, rendered by `[...path].astro` from the API's data.
- The template's `src/data/`, `src/mock/`, `public/media/` and `getStaticPaths` are not copied.

### 6.2 Server rendering

Each template gets the API's page data (`HomeData`, `ProductPageData`, `CategoryPage`, …) and the layout. `adapters/` turn them into what the template's components and `window.FleetCart.data` expect: a product card's prices, badges and URL; a product's variations and variants; the category menu; breadcrumbs. The adapters are pure functions with unit tests.

### 6.3 The browser bridge

In the template, `src/mock/index.ts` sets `axios.defaults.adapter`. The bridge takes its place: it translates each FleetCart request into a call to our `/api/v1/store/*` (through the storefront's existing `/api` proxy) and translates the answer back. The legacy JavaScript keeps calling its own routes, unchanged.

| FleetCart call | Our endpoint |
| --- | --- |
| `GET /cart/items`, `POST /cart/items`, `PUT`/`DELETE /cart/items/{id}`, `DELETE /cart/clear` | `GET /cart`, `POST /cart/lines`, `PATCH`/`DELETE /cart/lines/{variantId}` |
| `POST /cart/coupon`, `DELETE /cart/coupon` | `PUT /cart/code`, `DELETE /cart/code` |
| `POST /cart/shipping-method` | `PUT /cart/area` (B3) |
| `GET /products` (listing) | the search and category page endpoints, as JSON |
| `GET /suggestions` | the new suggestions endpoint (T1) |
| `POST /checkout` | `POST /checkout/orders`, with the OTP and Turnstile steps (O6) |
| `GET /countries/{c}/states` | the geography file the Area field already uses |
| `GET`/`POST`/`DELETE /compare/products` | browser storage, then product page data (T3) |
| `GET`/`POST`/`DELETE /account/wishlist/products` | the new wishlist endpoints (T2) |
| `GET /storefront/tab-products/...`, `featured-categories/...`, `product-grid/...`, `vertical-products/...` | collection, category and newest listings; recently viewed from browser storage |
| `DELETE /storefront/cookie-bar` | the consent cookie (O12) |

Requests the bridge can't answer (reviews, newsletter, notifications, flash sale until built) are never made, because their UI is hidden.

`request.ts`'s job (filling in session-dependent parts after load) is done by a small `session.ts` in the bridge: cart count, wishlist count, signed-in parts, and the account and order pages' data.

### 6.4 Performance

The template's JavaScript is over our budget of 50 KB per product page (phase-3-plan §8). Without changing the template's files:

- `axios` is aliased in Vite to a small wrapper over `fetch` with the same API the legacy code uses (about 1 KB instead of 21 KB).
- glightbox, drift-zoom and noUiSlider load only on the pages that use them (the template already imports them per page).
- The CSS is served as one cached file instead of inlined in each page (Astro's `inlineStylesheets: 'always'` becomes `'auto'`); 41 KB inlined in every page would slow every page after the first.
- The listing's first page and the product grid are rendered on the server inside the template's own card markup, so the largest image paints before Alpine starts and crawlers see the products. Alpine takes over that block when it starts.

Expected result, from the template's measured chunks less the mock and axios, plus an estimated 5 KB for the bridge: about 60 KB of JavaScript on most pages and about 85 KB on the product page. Q2 asks the owner to raise the budget to 90 KB. Lighthouse's limits (LCP 2.5 s, CLS 0.1, TBT 200 ms, accessibility 95) stay. Accessibility fixes that axe asks for (labels, roles, contrast) are made as attributes, without changing how things look.

### 6.5 Dependencies

The template's browser libraries are added to the workspace catalog at their current versions (ADR 0012's rules: pinned, Renovate's weekly group). None of them run in a Worker. `lodash-es` and `blueimp-md5` are only kept if the code still imports them after the bridge.

## 7. Build order

All steps are on `storefront/fleetcart`. The branch is merged once, after step 8, with its PR preview checked.

| Step | Contents | Done when |
| --- | --- | --- |
| 1 | **Ground:** delete `themes/classic/`; copy `legacy/`; Tailwind and Alpine in the storefront's Astro config; dependencies; Biome and TypeScript exclusions; the bridge's skeleton | The storefront builds with an empty theme that renders the template's layout |
| 2 | **Settings:** schema version 2, the v1 → v2 conversion, the `general` preset, `THEME_PRESETS`, onboarding, CLI, demo seed, SDK; the admin's Theme screen | Shared, core, API and admin tests pass; the demo store's theme converts |
| 3 | **Layout and home:** top nav, header with search (T1), mega menu and primary menu (T6), sidebar menu, side cart (T23), bottom navigation, footer, cookie bar as consent (O12), chat buttons, scroll to top; every home section (T24) | Home matches the template's demo at 1440 px and 390 px, in bn and en |
| 4 | **Catalogue:** listing for search, categories, collections and brands (B1, T5, T18, T19); categories and brands indexes; product page (B2, T20, T21, O13, O14, O15); compare (T3) | Listings and product pages match the template; filters, sort, pagination and add to cart work against the API |
| 5 | **Buying:** cart (B3), checkout (B4, O6), order complete (B5, O10), the SSLCommerz return, Meta checkout (O9) | An order is placed with COD and with online payment on the preview |
| 6 | **After the order:** tracking with cancel and returns (O7), the SMS confirm page (O8) | The orders and returns E2E flows pass |
| 7 | **Account:** sign in by code (B6), account layout and tabs (B7), orders with Order again (O22), addresses (O21), profile, wishlist (T2) | The account E2E flow passes |
| 8 | **The rest and the finish:** contact page (T11), CMS pages, 404; the Bangla pass (§5); the performance pass (§6.4); accessibility; E2E and Lighthouse; docs (§9); delete `design/storefront-astro/` | CI and the full preview pass |

## 8. Tests and CI

- **Unit:** the adapters, the bridge's request mapping, the v1 → v2 theme conversion, the preset, the new routes in `urls.ts`.
- **E2E:** `storefront.spec.ts`, `flows.spec.ts`, `smoke.spec.ts`, `launch.spec.ts` and the orders, returns and recovery specs use the old theme's markup; their selectors are rewritten for the template's markup (by role and label where the markup allows). axe runs on every page, as now.
- **Lighthouse:** the same pages and limits. The JavaScript budget check in `storefront.spec.ts` changes to Q2's number.
- **Worker size:** the storefront Worker stays under ADR 0004's 3 MiB; the template adds browser assets, not Worker code.

## 9. Documents

- ADR 0036, "The storefront is the FleetCart template", supersedes ADR 0035.
- `design/storefront-redesign/` (the old boards) is removed, or kept as history if the owner prefers (Q5).
- `design/storefront-astro/` is removed at the end of step 8; the theme is the source from then on.
- README's storefront lines and phase-3-plan §3.4's description of themes are updated.

## 10. Risks

- **The licence.** The template is ported from FleetCart, a paid CodeCanyon item. Envato's licences don't, as we read them, allow an item in a platform where many customers build their own shops, even with the Extended licence. The owner must confirm the licence covers this before the merge (Q4). The template's README also says its demo images must not be used publicly; none are copied.
- **Speed on cheap phones.** Even after §6.4, pages carry more JavaScript than today. The Lighthouse runs on the preview are the check.
- **Pages without JavaScript.** Cart, checkout and account need scripts, as in the template (O20).
- **Stores' changes.** Stores lose the sections and colours the template has no place for (§4.3).
- **Size of the change.** About 400 template files arrive and about 100 of ours go. Steps 1–8 keep the branch working at each step, but nothing reaches shoppers until the merge.

## 11. Questions for the owner

1. **Features (§3.2).** Do you agree with each recommendation? In short: build now T1, T2, T3, T5, T6, T11, T12, T18–T21, T23, T24; later T4 (reviews), T7 (flash sale), T8 (newsletter), T16 up-sells, T17, T22; drop T10, T13, T14, T15; T9 (blog) later or never.
2. **JavaScript budget.** Raise the per-page budget from 50 KB to 90 KB (gzipped) for this theme?
3. **Existing stores' themes.** Convert them as in §4.3, dropping the sections and colours the template can't show?
4. **Licence.** Does your FleetCart licence cover use across all stores on the platform?
5. **Old design boards.** Remove `design/storefront-redesign/`, or keep it as history?
