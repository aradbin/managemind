# FleetCart storefront — static Astro build

A static copy of the FleetCart storefront that runs without Laravel. It is built with
[Astro](https://astro.build) and uses dummy data taken from the FleetCart demo.

The markup comes from the original Blade views, ported one component at a time. The
original CSS and JavaScript are used unchanged, so the design, animations and
transitions are the same code that runs in the real storefront.

## Run it

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # static site in dist/
npm run preview    # serve dist/
```

Use npm here, not pnpm. The repository root is a pnpm workspace, and this folder is
deliberately not part of it.

## Layout

| Path | What it is |
| --- | --- |
| `src/pages/` | One file per storefront page. |
| `src/layouts/Layout.astro` | The shared layout (`storefront::layouts.master`): top nav, header, navigation, footer, sidebars, popups. |
| `src/components/` | Ports of the Blade components and partials, in folders that match the original views. |
| `src/legacy/` | The original storefront `resources/assets` (CSS, TypeScript, Alpine components) and icons, **copied unchanged**. The only edit is the `@source` line in `css/app.css`, which points Tailwind at the `.astro` files. |
| `src/legacy-core/` | `sharedPoll.ts` from the Core module, the one file the storefront JS imports from outside its folder. |
| `src/lang/` | The storefront's `lang/en/*.php` files as JSON, read by `trans()` in `src/lib/trans.ts`. |
| `src/lib/` | Helpers that stand in for Laravel: `trans()`, `route()`, `Js::from` (`js()`), class merging and icons. |
| `src/data/` | Dummy data: store settings and menus (`site.json`), home-page sections (`home.json`), the 140 demo products (`products.json`), which products each home section lists (`home-products.json`), the category tree, brands, tags, filters and sort orders (`catalog.json`), one file per product page (`product-pages/`), and the variants and custom options each product can be bought with (`product-options.json`). |
| `src/mock/` | A fake backend (see below). |
| `public/media/` | Product, banner and slider images from the demo. |

## The fake backend

The storefront JavaScript talks to the server through axios. `src/mock/index.ts`
installs an axios adapter that answers those requests in the browser, from
`src/data/`, after a short random delay. Anything the server would keep in the
session is kept in `localStorage` under keys starting with `fleetcart:`: the cart
and its shipping method and coupon, placed orders, the compare list, recently viewed
products, dismissed popups, and the customer accounts with their addresses,
wishlists, reviews and notifications. Clear those keys to reset the demo.

### Customer accounts

One customer is seeded from `src/data/account.json`, with the demo store's public
sign-in details: **admin@email.com** / **123456** (the login page is pre-filled with
them, as on the demo). The account has two addresses, five wishlist products, five
orders in different statuses (pending, processing, completed, canceled) and some
notifications. New accounts can be registered, or created at checkout.

- Signing in is kept in `localStorage`. The account pages send a guest to the login
  page and back again after signing in, and the login and register pages send a
  signed-in customer to their account.
- Form posts (login, register, logout, password reset, profile) are answered by
  `src/mock/web.ts`, with the same validation rules and messages as the real store.
  Errors, old input and success messages are shown after the redirect, as Laravel
  flashes them.
- No email is sent. The password reset link is written to the browser console.
- Email verification and reCAPTCHA are off. On the demo store, reCAPTCHA shows an
  "Invalid site key" error, so registering there fails.
- Social login (Google, Facebook) shows a notice.

`src/mock/api.ts` holds the handlers, one per Laravel route, each written as a port
of the original controller:

- the home-page product sections and the flash sale
- header search suggestions: the same MySQL full-text matching and ranking as the real store
- the product listing (`GET /products`): search, category, brand and tag, attribute
  and price filters, sorting, pagination and the price range of the result
- product reviews (the demo products have none)
- cart items, quantities and clearing; shipping methods. Adding an item checks
  variants, required custom options and stock, with the same error messages as the
  real store, and prices options the same way
- cross-sell products, coupons, and the cart total (subtotal + shipping − discount).
  Changing the cart drops its shipping method and coupon, as the real cart does
- checkout (`src/mock/checkout.ts`): the countries' states, and placing an order,
  validated with the same rules and messages as the real store
- the compare list and newsletter sign-up
- the account (`src/mock/account.ts`): orders, wishlist, product reviews (new reviews
  wait for approval), downloads (none of the demo products has files), notifications
  and the address book
- dismissing the cookie bar and the newsletter popup

### Using your own backend

1. Remove the `../mock` import from the scripts at the bottom of
   `src/layouts/Layout.astro` and `src/layouts/CheckoutLayout.astro`.
2. Set `baseUrl` in the inline `window.FleetCart` script in the same layouts to your
   API's address.

Your API then has to answer the same routes with the same JSON shapes as FleetCart.
`src/mock/api.ts` documents each one.

Pages that the real store renders from the query string, such as
`/products?query=…&sort=…` or `/products/<slug>?variant=…`, are built once. On load,
`src/mock/request.ts` applies the query string to the page, before Alpine starts.
It also renders the parts that depend on the session: the cart count, the empty
cart page, the redirect from `/checkout` when the cart is empty, the order
complete page (written from the order just placed), the signed-in customer's parts of
the layout and checkout, and the account pages that Laravel renders on the server
(dashboard, order details, notifications, profile; `src/mock/account-pages.ts`), the
compare page's filled or empty state, and the blog listings' search and pages
(`src/mock/blog.ts`). Remove that import too when your
server renders those pages.

The pages are rendered from `src/data/` at build time. To show live data instead,
fetch it in each page's frontmatter, or switch Astro to server rendering.

### Payments

No payment is taken, and the payment providers' scripts are not loaded:

- Cash on delivery, bank transfer and check / money order place the order, as on the
  real store.
- PayPal shows a Place Order button in place of PayPal's own button; it places the
  order as if the payment were approved.
- Every other gateway (Stripe, Razorpay, Paytm, bKash, …) places the order at once
  and goes to the order complete page, where the real store would send the visitor to
  the provider. Stripe's embedded card form is not shown.

### Coupons

The demo store has no coupons. `src/data/coupons.json` adds two samples, with the
real store's rules (minimum spend, usage limits, free shipping):

- `SAVE10`: 10% off
- `FREESHIP`: free shipping on orders of $100 or more

The demo charges no tax, so the checkout shows no tax lines.

## Images

The files in `public/media/` were downloaded from the FleetCart demo. Use them for
local development only, and replace them with your own before deploying the site
publicly.

## Status

| Phase | Pages | |
| --- | --- | --- |
| 1 | Layout and home page | done |
| 2 | Product listing and product detail | done |
| 3 | Cart, checkout, order complete | done |
| 4 | Account pages, login, register | done |
| 5 | Blog, brands, categories, contact, compare, CMS page, 404 | done |

The language and currency switchers show a notice; this build has one language and
one currency.

### Pages

- `/`: home
- `/products`: shop, with `?query=`, `?sort=`, `?perPage=`, `?page=`, `?viewMode=`,
  `?fromPrice=`, `?toPrice=` and `?attribute[<slug>][]=`
- `/categories/<slug>/products`, `/brands/<slug>/products`, `/tags/<slug>/products`
- `/products/<slug>`, with `?variant=<uid>`
- `/cart`
- `/checkout`; `/checkout/complete` after placing an order
- `/login`, `/register`, `/password/reset`, `/password/reset/complete?email=…&code=…`
- `/account` (dashboard), `/account/orders`, `/account/orders/view?id=<order>`,
  `/account/downloads`, `/account/wishlist`, `/account/notifications` (`?page=`),
  `/account/reviews`, `/account/addresses`, `/account/profile`
- `/blog/posts` (`?query=`, `?page=`), `/blog/posts/<slug>`,
  `/blog/categories/<slug>/posts`, `/blog/tags/<id>/posts`
- `/brands`, `/categories`
- `/compare`
- `/contact`
- `/privacy-policy`, `/return-policy`, `/faq`, `/terms-conditions` (CMS pages, from
  `src/data/pages.json`)
- any other path: the 404 page

A static site has no page per order or reset link, so the order and the reset
email and code are query parameters (the real store uses `/account/orders/<id>` and
`/password/reset/<email>/<code>`).

### Known differences from the demo

- The contact form has no reCAPTCHA. The demo shows a reCAPTCHA box that fails
  ("Invalid site key"), so its contact form never sends. In this build the message
  is checked like the real store's (email, subject, message), logged to the browser
  console, and answered with "Your message has been sent". Point the form at your
  backend to send mail.

- The order complete page was built from FleetCart's source and not compared with
  the demo, since that would mean placing a real order on the demo store.

- The account pages were compared with the demo's shared account, whose orders and
  addresses differ from the seeded ones. Saving a profile or an address, and the
  signed-in checkout, were built from FleetCart's source and not tried on the demo,
  so as not to change the shared account.

- When products tie on the sort value (products with variants have no price of their
  own, and no product has a rating), MySQL orders the tied rows in a way that depends
  on the page size. This build orders ties by id, so "Price: Low to High", "Price:
  High to Low" and "Top Rated" can show the tied products in a different order.
