// The storefront flows on the preview (phase-3-plan §9), on the template
// theme (theme-replacement-plan): a shopper browses the demo store's home, a
// category with filters and sorting, a product with the variant picker,
// search in English and in Bangla (a spelling variant), a static page, the
// language switch with hreflang, and a missing page. Axe on every page, at a
// phone and a desktop viewport. The demo catalog is seeded by the preview's
// database step (scripts/demo/catalog.ts); previews pick a store with
// ?store=, which a cookie then remembers. Every page is held to the one
// JavaScript budget (D1).
//
// Where the template does a thing its own way, the flow checks that way
// (§7.1 "Our UX patterns that go"): the template's filter sidebar instead of
// the sheet and its chips, its side cart instead of the mini-cart, "Add to
// Cart" on a card with options opening the product page instead of quick
// add, its header instead of the slim pinned bar, recently viewed as a home
// tab. The listing's filters and sort live in the page, not its address.
import { expect, type Page, test } from '@playwright/test';
import {
  answerConsent,
  expectAccessible,
  expectAddedToCart,
  expectScriptBudget,
  pickArea,
} from './helpers';
import { STOREFRONT } from './urls';

async function openStore(page: Page, store: string, path = '/') {
  const res = await page.goto(
    `${STOREFRONT}${path}${path.includes('?') ? '&' : '?'}store=${store}`,
  );
  expect(res?.status()).toBe(200);
  // A demo store with tracking tags asks for cookie consent first (a preview
  // database branched from production has the owner's tags).
  await answerConsent(page);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** A listing's "Showing 1-20 of N results", as N; 0 when nothing was found. */
async function productCount(page: Page): Promise<number> {
  const showing = page.locator('[x-data="ProductIndex"] [x-text="showingResults"]');
  const empty = page.getByRole('heading', { name: 'No products found!' });
  await expect(showing.or(empty).first()).toBeVisible();
  if (await empty.isVisible()) return 0;
  return Number(/of (\d+)/.exec(await showing.innerText())?.[1] ?? Number.NaN);
}

/** The template's filter sidebar: a panel on phones, opened by its button. */
async function openFilters(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
}

/** Each card's price as a shopper pays it: the sale price where there is one. */
async function cardPrices(page: Page): Promise<number[]> {
  const texts = await page
    .locator('[data-listing-grid] > [x-data^="ProductCard"]')
    .evaluateAll((cards) =>
      cards.map(
        (card) =>
          (
            card.querySelector('[x-text="formatCurrency(specialPrice)"]') ??
            card.querySelector('[x-text="formatCurrency(regularPrice)"]')
          )?.textContent ?? '',
      ),
    );
  return texts.map((p) => Number(p.replace(/[^\d]/g, '')));
}

/** The header's search: typed and sent (the phone's field has no button). */
/** The header's search field; on phones the template opens it from an icon. */
async function openSearch(page: Page, field: string, button: string) {
  const banner = page.getByRole('banner');
  if (isPhone(page)) {
    await banner
      .getByRole('button', { name: button, exact: true })
      .locator('visible=true')
      .first()
      .click();
  }
  return banner.getByPlaceholder(field).locator('visible=true').first();
}

async function searchFor(page: Page, field: string, button: string, text: string) {
  const search = await openSearch(page, field, button);
  await search.fill(text);
  const send = page.getByRole('banner').getByRole('button', { name: button });
  if (await send.isVisible()) await send.click();
  else await search.press('Enter');
}

/** The product page's own Add to Cart: the buy bar's on phones. */
const addToCart = (page: Page) =>
  page.locator('button[type=submit]', { hasText: 'Add to Cart' }).locator('visible=true');

/** A card in the listing grid. */
const card = (page: Page, name: string) =>
  page.locator('[data-listing-grid] > [x-data^="ProductCard"]', {
    has: page.getByRole('link', { name, exact: true }),
  });

/** A card's Add to Cart in the listing grid. */
const cardAdd = (page: Page, name: string) =>
  card(page, name).getByRole('button', { name: 'Add to Cart' });

test('browsing the English demo store', async ({ page }) => {
  await test.step('the home page', async () => {
    await openStore(page, 'demo');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('link[rel=alternate][hreflang=bn]')).toHaveAttribute('href', /\/bn$/);
    await expect(
      page.getByRole('link', { name: 'Red Jamdani saree', exact: true }).first(),
    ).toBeVisible();
    await expectAccessible(page, 'store home');
    await expectScriptBudget(page, 'the home page');
  });

  await test.step('a category, filtered to what is in stock and sorted by price', async () => {
    await page.goto(`${STOREFRONT}/categories/sarees`);
    await expect(page.getByRole('heading', { level: 1, name: 'Sarees' })).toBeAttached();
    // The counts come from the store's stock, which a preview branched from
    // production doesn't share with the seed: the filter must leave nothing
    // sold out, and no more than there was.
    const all = await productCount(page);
    expect(all).toBeGreaterThanOrEqual(2);
    await openFilters(page);
    const inStock = page.getByLabel('In stock only');
    const asked = page.waitForResponse((r) => /\/api\/listings\/category\?.*stock=1/.test(r.url()));
    await inStock.check();
    await asked;
    await expect(inStock).toBeChecked();
    if (isPhone(page)) await page.keyboard.press('Escape');
    // The count and the cards settle together once the answer is drawn.
    await expect
      .poll(async () => (await cardPrices(page)).length === (await productCount(page)))
      .toBe(true);
    const left = await productCount(page);
    expect(left).toBeGreaterThanOrEqual(1);
    expect(left).toBeLessThanOrEqual(all);
    await expect(page.locator('[data-listing-grid]').getByText('Out of Stock')).toHaveCount(0);

    // The sort applies on change, still in stock only.
    const sorted = page.waitForResponse((r) =>
      /\/api\/listings\/category\?.*sort=price_asc.*stock=1/.test(r.url()),
    );
    await page.getByText('Featured', { exact: true }).locator('visible=true').click();
    await page.getByText('Price: Low to High', { exact: true }).locator('visible=true').click();
    await sorted;
    // Cheapest first, whatever the store's prices are now.
    await expect.poll(async () => (await cardPrices(page)).length).toBe(left);
    const prices = await cardPrices(page);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    await expectAccessible(page, 'category with filters');
    await expectScriptBudget(page, 'a category');
  });

  await test.step('a product, choosing a size', async () => {
    await page.goto(`${STOREFRONT}/products/white-cotton-panjabi`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'White cotton panjabi' }),
    ).toBeVisible();
    await expect(page.locator('[data-sku]')).toHaveText('FAS-WHITE-COTTON-PANJABI-1');
    const size = page.getByRole('radio', { name: 'L', exact: true });
    // Mid-screen: a store's chat buttons float over the bottom corner on phones.
    await size.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await size.check({ force: true });
    await expect(page.locator('[data-sku]')).toHaveText('FAS-WHITE-COTTON-PANJABI-3');
    await expect(page.locator('[data-stock]')).toHaveText('In stock');
    await expect(page.getByRole('group', { name: 'Size: L' })).toBeVisible();
    await expect(page.locator('script[type="application/ld+json"]').first()).toBeAttached();
    await expectAccessible(page, 'product page');
    await expectScriptBudget(page, 'a product page');
    await addToCart(page).click();
    await expectAddedToCart(page);
    await expectAccessible(page, 'product page after Add to cart');
    // The side cart closes with Escape.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('complementary', { name: 'My Cart' })).toBeHidden();
  });

  await test.step('search in English', async () => {
    await searchFor(page, 'What are you looking for?', 'Search', 'saree');
    await expect(page).toHaveURL(/\/search\?q=saree/);
    await expect(page.getByRole('link', { name: 'Red Jamdani saree', exact: true })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expectAccessible(page, 'search results');
  });

  await test.step('a static page', async () => {
    await page.goto(`${STOREFRONT}/pages/about-us`);
    await expect(page.getByRole('heading', { level: 1, name: 'About us' })).toBeVisible();
    await expectAccessible(page, 'static page');
  });

  await test.step('the language switch keeps the page', async () => {
    await page.goto(`${STOREFRONT}/products/red-jamdani-saree`);
    if (isPhone(page)) {
      // The side menu's More tab, where the top bar is hidden.
      await page.getByRole('button', { name: 'Menu' }).click();
      await page
        .getByRole('complementary', { name: 'Menu' })
        .getByText('More', { exact: true })
        .click();
      await page.getByRole('link', { name: /^বাংলা/ }).click();
    } else {
      // The top bar's language menu.
      await page.getByText('English', { exact: true }).locator('visible=true').click();
      await page.getByText('বাংলা', { exact: true }).locator('visible=true').click();
    }
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page).toHaveURL(/\/bn\/products\//);
    await expect(page.getByRole('heading', { level: 1, name: 'লাল জামদানি শাড়ি' })).toBeVisible();
    await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveAttribute(
      'href',
      /\/products\/red-jamdani-saree$/,
    );
    await expectAccessible(page, 'product page in Bangla');
  });

  await test.step('a missing product is a 404 with the store around it', async () => {
    const res = await page.goto(`${STOREFRONT}/products/no-such-product`);
    expect(res?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Oops! Page Not Found.' }),
    ).toBeVisible();
    // The header, or on phones the bottom bar, still leads to the cart.
    await expect(
      page
        .getByRole('link', { name: /^(\d+ )?Cart$/ })
        .locator('visible=true')
        .first(),
    ).toBeVisible();
    await expectAccessible(page, 'not found');
  });
});

test('adding from a card, and recently viewed products', async ({ page }) => {
  await test.step('Add to Cart on a card adds it there', async () => {
    await openStore(page, 'demo', '/categories/sarees');
    const add = cardAdd(page, 'Blue cotton saree');
    await add.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await add.click();
    await expectAddedToCart(page);
    await expect(
      page.getByRole('complementary', { name: 'My Cart' }).getByRole('link', {
        name: 'Blue cotton saree',
        exact: true,
      }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('a card with options opens its product page to choose', async () => {
    await page.goto(`${STOREFRONT}/categories/panjabis`);
    // The template's card has no Add to Cart for a product with options:
    // the whole card leads to the product page.
    await expect(card(page, 'White cotton panjabi')).toBeVisible();
    await expect(cardAdd(page, 'White cotton panjabi')).toHaveCount(0);
    const name = card(page, 'White cotton panjabi').getByRole('link', {
      name: 'White cotton panjabi',
      exact: true,
    });
    await name.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await name.click();
    await expect(page).toHaveURL(/\/products\/white-cotton-panjabi/);
    const size = page.getByRole('radio', { name: 'L', exact: true });
    await size.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await size.check({ force: true });
    await expect(page.getByRole('group', { name: 'Size: L' })).toBeVisible();
    await addToCart(page).click();
    await expectAddedToCart(page);
    await expectAccessible(page, 'product page after choosing options');
    await page.keyboard.press('Escape');
  });

  await test.step('the home page lists the products viewed', async () => {
    await page.goto(`${STOREFRONT}/products/red-jamdani-saree`);
    await page.goto(`${STOREFRONT}/products/white-cotton-panjabi`);
    await page.goto(`${STOREFRONT}/`);
    // The home page's "Hot Best Sellers" section has the tab.
    const panel = page.locator('section[data-section]', {
      has: page.getByText('Recently Viewed', { exact: true }),
    });
    const tab = panel.getByText('Recently Viewed', { exact: true }).locator('visible=true');
    await tab.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tab.click();
    await expect(panel.getByRole('link', { name: 'Red Jamdani saree', exact: true })).toBeVisible();
    await expect(
      panel.getByRole('link', { name: 'White cotton panjabi', exact: true }),
    ).toBeVisible();
    await expectAccessible(page, 'home with recently viewed');
  });
});

test('colour choices, better picks and cart suggestions', async ({ page }) => {
  await test.step('a colour option shows as dots', async () => {
    await openStore(page, 'demo', '/products/cotton-kurti');
    const navy = page.getByRole('radio', { name: 'Navy', exact: true });
    await expect(page.getByRole('radio', { name: 'Maroon', exact: true })).toBeChecked();
    await navy.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await navy.check({ force: true });
    await expect(page.getByRole('group', { name: 'Colour: Navy' })).toBeVisible();
    await expectAccessible(page, 'colour option');
  });

  await test.step('the cart suggests what the store set for its products', async () => {
    await addToCart(page).click();
    await expectAddedToCart(page);
    await page.keyboard.press('Escape');
    await page.goto(`${STOREFRONT}/cart`);
    const suggested = page.locator('section', {
      has: page.getByRole('heading', { name: 'You might also like' }),
    });
    for (const name of ['Pink three-piece', 'Sky blue three-piece'])
      await expect(suggested.getByRole('link', { name, exact: true })).toBeVisible();
    await expectAccessible(page, 'cart with suggestions');
    // Without the kurti, there's nothing to suggest: the section goes.
    await page
      .getByRole('button', { name: 'Remove', exact: true })
      .locator('visible=true')
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'You might also like' })).toHaveCount(0);
  });

  await test.step('a product page offers its better picks', async () => {
    await page.goto(`${STOREFRONT}/products/green-khadi-panjabi`);
    const picks = page.locator('aside', {
      has: page.getByRole('heading', { name: 'You might also like', exact: true }),
    });
    await expect(
      picks.getByRole('link', { name: 'Black silk panjabi', exact: true }).first(),
    ).toBeVisible();
    await expectAccessible(page, 'product with better picks');
  });
});

test('the cart and checkout', async ({ page }) => {
  await openStore(page, 'demo', '/products/blue-cotton-saree');
  await addToCart(page).click();
  await expectAddedToCart(page);

  await test.step('the cart', async () => {
    await page.goto(`${STOREFRONT}/cart`);
    // On phones the template's summary gives way to a checkout bar.
    if (!isPhone(page)) {
      await expect(page.getByRole('heading', { level: 2, name: 'Cart Summary' })).toBeVisible();
    }
    await expect(page.getByText('1 item', { exact: true }).first()).toBeVisible();
    await expect(
      page
        .getByRole('link', { name: /^Checkout/ })
        .locator('visible=true')
        .first(),
    ).toBeVisible();
    await expectAccessible(page, 'cart');
  });

  await test.step('checkout: problems shown, then the area found by typing', async () => {
    await page.goto(`${STOREFRONT}/checkout`);
    // The template shows its "Secure checkout" line from tablets up.
    if (!isPhone(page)) await expect(page.getByText('Secure checkout')).toBeVisible();
    await page.getByRole('button', { name: 'Place Order' }).click();
    // Each field says what is wrong, and the first one takes the focus.
    await expect(page.locator('[data-checkout-error]').first()).toHaveText('Please fill this in.');
    await expect(page.locator('#customer-phone')).toBeFocused();
    await expectAccessible(page, 'checkout with problems');
    await pickArea(page, { name: 'Dhanm', id: 513 });
    await expect(page.locator('#area')).toHaveValue(/Dhanmondi/);
    await expect(page.locator('[data-delivery-note]')).toContainText('৳');
  });
});

// The states the store or the server can put checkout in. The demo store
// stays open and serves everywhere for the other tests, so the API's answers
// are stood in for here; the answers themselves are tested in the API's suite.
test('checkout when the store or the server says no', async ({ page }) => {
  await openStore(page, 'demo', '/products/blue-cotton-saree');
  await addToCart(page).click();
  await expectAddedToCart(page);
  await page.goto(`${STOREFRONT}/checkout`);
  await page.locator('#customer-phone').fill('01711000123');
  await page.locator('#name').fill('Test Shopper');
  await page.locator('#line').fill('House 1, Road 2');
  const orders = '**/api/checkout/orders*';

  await test.step('an area the store does not serve, as soon as it is picked', async () => {
    await page.route('**/api/cart/area*', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), zone: null } });
    });
    await pickArea(page, { name: 'Dhanm', id: 513 });
    await expect(page.locator('[data-checkout-error]')).toHaveText(
      'The store doesn’t deliver to this area.',
    );
    await expect(page.locator('[data-delivery-note]')).toContainText(
      'The store doesn’t deliver to this area.',
    );
    await page.unroute('**/api/cart/area*');
    await pickArea(page, { name: 'Dhanm', id: 513 });
    await expect(page.locator('[data-delivery-note]')).toContainText('days');
    await expect(page.locator('[data-checkout-error]')).toHaveCount(0);
  });

  await test.step('prices changed: the new total, the line marked', async () => {
    await page.route(orders, (r) => r.fulfill({ status: 409, json: { code: 'price_changed' } }));
    await page.route('**/api/cart?*', async (route) => {
      const res = await route.fetch();
      const cart = await res.json();
      cart.lines[0].unitPrice += 5000;
      await route.fulfill({ response: res, json: cart });
    });
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Prices changed' })).toBeVisible();
    await expect(page.getByText(/^Was ৳[\d,]+, now ৳[\d,]+$/)).toBeVisible();
    await page.unroute('**/api/cart?*');
    await page.unroute(orders);
  });

  await test.step('the phone code: a dialog that confirms by itself', async () => {
    await page.route(orders, (r) => r.fulfill({ status: 403, json: { code: 'otp_required' } }));
    await page.route('**/api/checkout/otp?*', (r) => r.fulfill({ json: { sent: true } }));
    await page.route('**/api/checkout/otp/verify*', (r) =>
      r.fulfill({ json: { otpToken: 'token' } }),
    );
    await page.getByRole('button', { name: 'Place Order' }).click();
    const dialog = page.getByRole('dialog', { name: 'Confirm your mobile number' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('01711-000123')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Send a new code in 0:4\d$/ })).toBeDisabled();
    await expectAccessible(page, 'checkout asking for the phone code');
    await page.unroute(orders);
    // The order goes again with the token; this time the store has paused.
    let token: unknown;
    await page.route(orders, (r) => {
      token = r.request().postDataJSON().otpToken;
      return r.fulfill({ status: 503, json: { code: 'checkout_paused' } });
    });
    await dialog.getByLabel('6-digit code').pressSequentially('123456');
    await expect(dialog).toBeHidden();
    await expect.poll(() => token).toBe('token');
  });

  await test.step('the store paused: the form gives way to a panel', async () => {
    await expect(
      page.getByRole('heading', { name: 'The store is not taking orders right now.' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Place Order' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Back to cart' }).last()).toBeVisible();
    await expectAccessible(page, 'checkout paused');
    await page.unroute(orders);
  });
});

test('the header stays on scroll, and search suggestions', async ({ page }) => {
  await openStore(page, 'demo', '/categories/sarees');
  const header = page.getByRole('banner');
  await page.mouse.wheel(0, 1200);
  // The template's header sticks to the top (on phones the cart is on the bottom bar).
  await expect(
    page
      .getByRole('link', { name: /^(\d+ )?Cart$/ })
      .locator('visible=true')
      .first(),
  ).toBeInViewport();
  const field = await openSearch(page, 'What are you looking for?', 'Search');
  await expect(field).toBeInViewport();
  await field.fill('sar');
  // Categories first, then products, each a link.
  await expect(header.getByRole('link', { name: 'Sarees', exact: true }).first()).toBeVisible();
  await expect(header.getByRole('link', { name: /^Red Jamdani saree/ }).first()).toBeVisible();
  await expectAccessible(page, 'search suggestions');
});

test('searching the demo store in Bangla with another spelling', async ({ page }) => {
  await openStore(page, 'demo', '/bn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  // The product is "সিলেটি চা পাতা"; shoppers often type ী for ি.
  await searchFor(page, 'কী খুঁজছেন?', 'খুঁজুন', 'সিলেটী চা');
  await expect(page.getByRole('link', { name: 'সিলেটি চা পাতা', exact: true })).toBeVisible();
  await expectAccessible(page, 'Bangla search results');

  await page.goto(`${STOREFRONT}/bn/search?q=${encodeURIComponent('কফি')}`);
  await expect(page.getByRole('link', { name: 'ইনস্ট্যান্ট কফি', exact: true })).toBeVisible();

  // Banglish: the same product typed in Latin letters, however spelled.
  for (const q of ['sileti cha', 'shileti cha pata']) {
    await page.goto(`${STOREFRONT}/bn/search?q=${encodeURIComponent(q)}`);
    await expect(page.getByRole('link', { name: 'সিলেটি চা পাতা', exact: true })).toBeVisible();
  }
  // Nothing found: the store's own spelling, offered.
  await page.goto(`${STOREFRONT}/bn/search?q=${encodeURIComponent('ইনস্টেন্ট কফি')}`);
  await page.getByRole('link', { name: 'ইনস্ট্যান্ট কফি', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ইনস্ট্যান্ট কফি');
  // The header suggests a category from Banglish too.
  const field = await openSearch(page, 'কী খুঁজছেন?', 'খুঁজুন');
  await field.fill('chal');
  await expect(
    page.getByRole('banner').getByRole('link', { name: 'চাল ও ডাল', exact: true }).first(),
  ).toBeVisible();
});
