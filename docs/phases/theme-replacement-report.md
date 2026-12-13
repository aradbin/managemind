# Theme replacement report: the template next to the wired theme

- Date: 2026-12-10
- Plan: [theme-replacement-plan.md](theme-replacement-plan.md) §11 (checks), D1 (JavaScript budget), D11 (visual check)
- Branch: `storefront/fleetcart`

## 1. How the visual check was made (D11)

- **The template:** a scratch copy of `design/storefront-astro`, run with `astro dev` and its own mock backend, on port 4400.
- **Ours:** a local store, `fleetcart`, loaded by a local-only fixture script with the template's demo content through our core commands:
  - 152 categories in the template's tree;
  - 19 brands with their logos;
  - 140 products with prices, sale prices, galleries, variant photos, descriptions, options and attributes;
  - the home page's sections, with the template's slides, banners, tabs (as collections, in the template's order), features and featured categories;
  - the category menu with its icons and panel pictures;
  - the product page banner, the static pages, and the store's contact details.

  The script reads the template folder, which is removed at the end (D12), so it is not committed.
- **The same font on both sides:** the template loads Poppins from Google Fonts. The screenshot script serves it our self-hosted Poppins files, so both sides draw the same font.
- **Hidden on both sides:**
  - the template's cookie bar (marked accepted) and our consent banner (consent cookie set);
  - Astro's dev toolbar on the template;
  - our local "development store" note.
- **Settled pages:** animations and transitions are off, each page is scrolled once so lazy images load, then it is shot full length.
- **Widths:** 1440 px and 390 px, at 1× (the composites are what a person looks at; the full-size shots stay out of git).
- **Composites:** in `theme-replacement-report/`, one per page and width: **template | ours | diff**. In the diff, ours is faded and every pixel that differs from the template by more than 40 levels is red. 1440 px composites are at half scale.
- **The score** is the share of red pixels over the taller page. A page that is a few pixels taller or shorter near the top shifts everything below it, so the score is a pointer for review, not a verdict: every composite was looked at, and every difference is classified below.

## 2. Pages

| Page | Template → ours | 1440 | 390 | What differs |
| --- | --- | --- | --- | --- |
| Home | `/` → `/` | 19% | 19% | Content (§3): flash sale with its vertical lists, blog, newsletter, ratings, primary menu links, category menu names. Same sections, order and look. |
| Categories | `/categories` → `/categories` | 5% | 9% | Footer only (§3). |
| Brands | `/brands` → `/brands` | 4% | 7% | Footer only. |
| Category listing | `/categories/laptops/products` → `/categories/laptops` | 12% | 25% | Category banner (no such field), ratings, the default sort (ours "Featured", the template's "Latest"), our Availability filter, filters from every attribute where the template shows the category's own. |
| Brand listing | `/brands/apple/products` → `/brands/apple` | 14% | 23% | As the category listing. |
| Search | `/products?query=shirt` → `/search?q=shirt` | 3% | 13% | Ours shows attribute filters on search too; ratings. |
| Product | `/products/naranjasabor-mens-denim-jackets` | 11% | 13% | Ours: Buy now, and the delivery, COD and returns box (agreed, §2.2 of the plan). The template's: short description, "You might also like" list, tags row, reviews tab, rich description with pictures (ours keeps text; the fixture flattened it). |
| Product with options | `/products/5xl-plus-size-…-men-shirt` | 14% | 15% | As above, and the colour option shows as text buttons, not colour dots (option values have no colour, §4). |
| Cart, empty | `/cart` | 3% | 8% | Footer only. |
| Cart, one item | `/cart` | 7% | 12% | Ours: the delivery box under the items. The template's cross-sells (none in our data). |
| Checkout, one item | `/checkout` | 3% | 8% | Our fields (phone, area, delivery charge, COD), as agreed. The template's country, state, shipping methods, 17 gateways and billing address are not ours. Same layout, components and order summary. |
| Compare, empty | `/compare` | 3% | 8% | Footer only. |
| Contact | `/contact` | 2% | 6% | Footer only. |
| Static page | `/privacy-policy` → `/pages/privacy-policy` | 6% | 12% | The body: the fixture keeps the text, not the template's headings and spacing. |
| FAQ | `/faq` → `/pages/faq` | 7% | 14% | As the static page. |
| Sign in | `/login` → `/account` | 4% | 11% | Ours signs in with a code (email or phone), not a password: one field, then the code. Same auth layout. |
| Not found | `/nope` | 3% | 7% | Footer only. |

**Bangla** (`bangla-390.webp`): home, product and checkout of the `demo` store at 390 px, in Bangla. Bangla text is drawn in Hind Siliguri inside the Poppins stack, numerals in Bangla per the store's setting, and the Taka sign after the amount.

## 3. Content differences (not bugs)

- **Money:** ৳ and our number format instead of `$1,250.00`. Prices are the template's amounts in taka.
- **Features left for later or never (D4):**
  - ratings and reviews: the stars and "0 Review" lines under each card, and the reviews tab, are hidden, so our cards are about 20 px shorter, which shifts every row below;
  - the flash sale and its three vertical product lists, the blog, and the newsletter;
  - the currency switcher, notifications and downloads.
- **The footer:** the template's columns are menus set in its admin. Ours lists the store's categories, then help links (track, account, the store's pages). Its payment logos are the ways the store takes payment (here, cash on delivery only). Its copyright line carries the store's business details.
- **The primary menu:** the template's "Shop, Blog, Buy Now!" links are its demo menu. The fixture sets none.
- **The category menu:** ours names each category by its own name ("Electronics"), where the template's menu has a label ("Consumer Electronics"). Menu entries whose link wasn't a category were left out.
- **Products and order:** listing order follows our default sort. Featured categories show each category's products, where the template's mock returns a fixed list.
- **Descriptions and static pages:** the fixture turned the template's HTML into plain paragraphs.

## 4. Data the template shows that our API doesn't provide

Not added; each would be a new API field (owner's rule):

- **A short description** under the product's price.
- **Public tags:** the product page's tags row and `/tags/{tag}` listings. Products have tags, but they are only used for search.
- **Per-category filter attributes:** the template shows only the attributes set for a category; ours shows every filterable attribute its products have.
- **Reviews, the flash sale, the blog and the newsletter** (D4: later).

Added on Dec 12, at the owner's request (migration 0057):
- **Colour options:** an option can show as colours, with a colour per value, picked in the admin; the product page draws the template's colour dots.
- **Category picture and banner:** set in the admin's category editor. The picture is the category's on the home page and the categories page, else its first product's photo as before; the banner shows above the category's listing, from 1024 px wide, as in the template.
- **Up-sells and cross-sells:** up to 20 of each per product, chosen in the product editor. Up-sells fill the product page's "You might also like" sidebar; cross-sells of the cart's products fill the cart page's "You might also like", without products already in the cart. The cart's section goes when there are none.

## 5. Bugs the check found, fixed

| Bug | Fix | Commit |
| --- | --- | --- |
| The top brands section was empty: it was left as a placeholder until brand pages existed. | The home page's data carries each top brands section's brands with logos. | f121346 |
| The product grid's second row was short: tabs carried 12 products, the template's grid shows two rows of seven. | 14 products per tab. | e307dec |
| The store message page's `<style>` was bundled into the shared stylesheet: its `body` font, colour and background, and a `main` width, applied to every store page and overrode the theme font where the template sets none (the listing sidebar's prices were drawn in a system font). | Its style is inline, on that page only. | 3df802f |

## 6. JavaScript per page (D1: 80 KB)

Gzipped (level 9), cold, every script a page loads including imported chunks and inline scripts, on the `fleetcart` store:

| Page | KB | Files |
| --- | --- | --- |
| Home | 58.2 | 20 |
| Category listing | 64.2 | 20 |
| Search | 61.2 | 20 |
| Product | 73.7 | 22 |
| Categories, brands, static page | 47.4 | 17 |
| Cart | 48.9 | 20 |
| Checkout, one item | 57.2 | 22 |
| Account | 58.2 | 27 |
| Track | 51.5 | 21 |
| Compare | 49.0 | 20 |
| Contact | 50.6 | 21 |

Every page is under 80 KB; the E2E suite's budget check counts the same way.

## 7. Lighthouse (local, simulated mobile, median of three)

Run against local Workers with the CI's URLs and limits. Local numbers run slower than the preview's (no edge cache, a development Worker), so they point at causes rather than settle pass or fail.

| Page | LCP ms | TBT ms | CLS | Accessibility |
| --- | --- | --- | --- | --- |
| `/` | 2581 | 298 | 0.001 | 0.95 |
| `/categories/sarees` | 1823 | 217 | **0.559** | 0.98 |
| `/products/red-jamdani-saree` | 3189 | 127 | 0.001 | 0.99 |
| `/bn` | 1980 | 325 | 0.002 | 0.95 |
| `/bn/cart` | 2576 | 69 | 0.035 | 1.00 |
| `/bn/checkout` (empty cart, goes to the cart) | 4906 | 44 | 0.017 | 1.00 |
| `/bn/track` | 2269 | 66 | 0.001 | 0.98 |
| `/bn/orders/thanks` | 2419 | 0 | 0.000 | 1.00 |
| `/bn/c` | 2869 | 0 | 0.002 | 1.00 |

Fixed since this run (063df3b):
- checkout with no cart now goes to the cart before loading anything;
- the track page's form is in the HTML, so it no longer shifts the footer (CLS was 0.347).

- **CLS on the category page: 0.56 → 0.00** (three runs; owner's choice, Dec 12). On phones the listing sits above the sidebar and the template draws the products only once Alpine starts, so everything below moved down. The grid now arrives holding one of the template's own skeleton cards per product of the first page; Alpine removes them as it draws the cards, which are exactly as tall at 390 and 1440 px. The skeleton's star row is hidden while reviews are (D4), as the cards' is. Drawing the first cards on the server (option b) stays possible later, for products before the scripts and without them.

- **The Bangla font on English pages: 214 KB → 6 KB** (owner's choice, Dec 12). Every price's Taka sign (U+09F3) is in the Bengali block and Poppins lacks it, so English pages downloaded Hind Siliguri in each price weight. The sign now comes from a 2.5 KB cut of Hind Siliguri per weight (`public/fonts/hind-siliguri-taka-*`), drawn exactly as before; Bangla pages are unchanged. After it, local medians: home LCP 2442 ms (was 2581), product 2531 ms (was 3189). The product page's LCP element is the announcement bar's text, painted at first paint, which waits on the linked stylesheet (about 1 s of render delay in Lighthouse's model, D8), not on fonts, so the icon font's preload was not added. On the preview, with product photos, the photo is likely the LCP element instead.

- **TBT on home: about 400 → about 300 ms** (owner's choice, Dec 12; still over 200). Alpine set up all 71 components in one 450–770 ms task. Home sections after the first now start one per task (`bridge/stagger.ts`); each takes 17–48 ms. The rest is the layout's own start (the template's `App` component around the header, menus, side cart and popups: about 225 ms on the simulated phone, the header 56 ms of it) and the page re-laying out after each section draws its cards. Local runs: home 265–336 ms, Bangla home 254–440 ms.
- **Then the layout's hidden panels** (side menu, side cart, newsletter popup, cookie bar, scroll to top) start in tasks of their own too, before the sections (owner, Dec 12). Local medians: home 236 ms (180–282), Bangla home 301 ms (226–321); the product page 31 ms. Still over 200 locally; the preview's run decides, before setting up far sections only when scrolled near.

### 7.1 The preview (Dec 12)

CI's Lighthouse step runs only once the E2E passes, and the full preview's E2E failed on requests Cloudflare stopped at the Free plan's CPU limit (§7.2). So the repo's Lighthouse config ran from the session's container against the PR's deployed preview, on CI's nine URLs (three runs each, median):

| Page | LCP ms | TBT ms | CLS | Accessibility |
| --- | --- | --- | --- | --- |
| `/` | 1380 | **215** | 0.000 | 0.95 |
| `/categories/sarees` | 1380 | 190 | 0.000 | 0.98 |
| `/products/red-jamdani-saree` | 1380 | 147 | 0.000 | 0.99 |
| `/bn` | 1680 | 180 | 0.000 | 0.95 |
| `/bn/cart` | 1680 | 134 | 0.035 | 1.00 |
| `/bn/checkout` (empty cart, goes to the cart) | 1830 | 164 | 0.035 | 1.00 |
| `/bn/track` | 1680 | 146 | 0.000 | 0.98 |
| `/bn/orders/thanks` | 1851 | 0 | 0.000 | 1.00 |
| `/bn/c` | 2280 | 0 | 0.000 | 1.00 |

Every limit passed but TBT on the English home page (215 ms; runs 227, 215, 139). The SEO category's lower score is the preview's noindex and the demo store's missing meta description, neither asserted nor changed by this work.

- **Then far home sections start only when near** (owner, Dec 12). Sections after the first wait until they come within a screen of the viewport (an `IntersectionObserver`, `data-mm-later="near"`), then join the one-per-task queue. A section far down costs nothing until the shopper scrolls towards it; scrolling through the page starts every one, with no errors, at 390 and 1440 px. Local runs: home 212, 167, 122 ms (median 167, was 236); Bangla home 165, 158, 108 (median 158, was 301). CLS 0.001 and 0.002.

### 7.2 CPU-limited requests in the preview's E2E

Four full-preview runs failed in E2E on requests Cloudflare stopped at the Free plan's CPU limit (`exceededCpu` in Workers Observability, an empty 503): placing an order, a courier parcel update, the test mailbox, the admin's `me`, and saving a confirmation outcome in sales recovery. Six in the week, all on this PR's API Worker during its E2E, on routes this work doesn't change; production's API used more CPU per request in the same week without any being stopped. The owner chose to merge as in phase 5c (Dec 12). ADR 0013's trigger for Workers Paid, the first stop in production, is unchanged.

Still open, needing the owner's decision (D1, D8):
- **LCP on the product page (local median 2531 ms):** the first paint waits on the linked stylesheet (D8). The icon fonts (178 KB) remain; cutting them to the icons used needs the admin's free-text icon field to become a picker (later, only if the preview still fails).
- ~~TBT on home~~: under 200 locally since far sections start when near (§7.1); the next preview run confirms it.

## 8. E2E flows moved to the template's way

No flow was deleted and no assertion weakened. The flows that tested a behaviour the template does differently (plan §7.3) now test the template's version:

| Before (old theme) | Now (template) |
| --- | --- |
| Load more on listings | The template's numbered pages |
| Quick add from a card's option picker | A card with options opens the product page; a card without adds at once |
| Filter chips and one-tap price ranges | The filter sidebar, the price slider's fields, In stock and On sale |
| Desktop mini-cart after adding | The side cart |
| The slim bar pinned on scroll | The template's header, which stays on scroll |
| Promo code in the cart | Code at checkout, in the template's coupon field |
| Address delete with Undo | Delete with the template's confirm dialog |
| Headings and labels of the old theme | The template's, in Bangla and English |

`e2e/tests/helpers.ts` gained the template's selectors, waits for Alpine's fades before the axe check, and the JavaScript budget that follows imports (D1).
