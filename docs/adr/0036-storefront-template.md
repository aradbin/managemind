# ADR 0036: The storefront theme is replaced with the FleetCart template

- Status: Accepted. Built on `storefront/fleetcart` (Dec 2026). Supersedes [ADR 0035](0035-storefront-redesign.md).
- Date: 2026-12-10
- Plan: [theme-replacement-plan.md](../phases/theme-replacement-plan.md) (decisions D1–D13 in §12). Visual check: [theme-replacement-report.md](../phases/theme-replacement-report.md). Code: `apps/storefront/src/themes/classic/`

## Context

The owner supplied a finished storefront, an Astro port of FleetCart (Alpine.js, Tailwind 4, the template's own TypeScript), and asked for its exact UI and UX on our API. ADR 0035 had redesigned the `classic` theme in place, step by step, from our own boards. That approach changes an existing theme; this one replaces it. Only the demo stores used the theme, so no store's saved design had to be carried over.

## Decision

1. **Replace, don't edit.** The old theme folder and its design boards were deleted in one commit, and the template was copied into `themes/classic/` byte for byte in the same commit (9aa045b). Every later commit is wiring, so a diff against that commit shows each change to the template.
2. **What may change in the template's code:** content becomes API data and translations; links and media go through our helpers; the primary colour and font become CSS variables; pages are split into our page templates; `data-*` hooks and scripts are added; patterns the template already has are repeated. Anything else is listed as a departure (plan §3A), agreed with the owner or for review.
3. **Nothing visual from the old theme.** Behaviour that isn't visual (cart, checkout, phone code, Turnstile, the Area field, recently viewed, Meta and attribution events, consent) moved first into DOM-free modules in `apps/storefront/src/lib/client/`, with their tests, and the template's markup is bound to them.
4. **A bridge, not a rewrite.** The template's code keeps calling FleetCart's routes through axios. The name `axios` points at a small wrapper (D2) that hands each call to the bridge, which answers from our `/api/*` in FleetCart's shape. The first products of listings and home tabs come with the page (D3).
5. **Theme settings version 2** (D6, D7): primary colour, font (`poppins` or `system`), logo, favicon, menus, footer, the product banner and the template's seven home section types (`slider`, `features`, `featured_categories`, `banners`, `product_tabs`, `product_grid`, `top_brands`). One preset, `general`; the preset mechanism stays for later ones. Migration `0054_theme_v2.sql` replaced saved version 1 themes with the preset, keeping logo and favicon.
6. **Contrast is fixed in the colour variables** (D7): `neutral-400`, `red-500`, `red-600` and `green-500` are darkened just enough for WCAG AA, not in the markup.
7. **Fonts:** Poppins and Hind Siliguri, self-hosted; Bangla letters fall back to Hind Siliguri on every page.
8. **Budgets:** one JavaScript budget of 80 KB compressed per page, counting imported chunks (D1); the CSS is one cached file (D8). Lighthouse's LCP, CLS and TBT limits stay the deciding test.
9. **No view transitions** (D9). **Speculation Rules** prefetch cacheable pages on hover and prerender as a tap begins (D10); tracking and session requests wait until a prerendered page is shown.
10. **The template's features:** search suggestions, wishlist, compare, brands, the mega menu, contact, categories, list view and the price slider are built. Reviews, flash sale, blog and newsletter come later, hidden until then; password login, the currency switcher, notifications and downloads are not offered (D4). Our features (phone-code sign-in and checkout, the Area field, COD and online payment, tracking and returns, the SMS confirm link, Meta checkout, WhatsApp, consent, SEO) are kept inside the template's look.
11. **What the template didn't have** was built only from its own components, and is listed for review in plan §3.

## Consequences

- The storefront looks like the template on every page; the visual check (report §2) shows structure matching on all 17 pages, with differences from content or agreed additions.
- Pages carry more JavaScript than the old 50 KB budget (47–74 KB). Lighthouse on the preview decides whether lazy-loading heavy libraries is needed; that change would go to the owner first.
- Data the template shows that our API lacks (report §4) stays hidden until it is built.
- Adding a theme or a preset later works as before: a theme is a folder of templates; a preset is tokens and sections.
