// What the E2E flows share: the dev mailbox, signing in with a code, TOTP,
// the admin's own Bangla messages, and the axe check every screen gets.
import { createHmac } from 'node:crypto';
import { deflateSync, gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { billingBn } from '../../apps/admin/src/i18n/billing-bn';
import { bn as baseBn } from '../../apps/admin/src/i18n/bn';
import { launchBn } from '../../apps/admin/src/i18n/launch-bn';
import { onlineStoreBn } from '../../apps/admin/src/i18n/online-store-bn';
import { ordersBn } from '../../apps/admin/src/i18n/orders-bn';
import { DEV_TOKEN } from './people';
import { API } from './urls';

// The base messages and the screens' own catalogs (apps/admin/src/i18n).
const bn = { ...baseBn, ...launchBn, ...billingBn, ...onlineStoreBn, ...ordersBn };
type Key = keyof typeof bn;

/** An admin message in Bangla, with {placeholders} filled. */
export function t(key: Key, params: Record<string, string> = {}): string {
  return bn[key].replace(/\{(\w+)\}/g, (m, name: string) => params[name] ?? m);
}

interface Mail {
  subject: string;
  text: string;
  createdAt: string;
}

async function mailbox(to: string): Promise<Mail[]> {
  const res = await fetch(`${API}/v1/_dev/mailbox?to=${encodeURIComponent(to)}`, {
    headers: DEV_TOKEN ? { 'x-dev-token': DEV_TOKEN } : {},
  });
  if (!res.ok) throw new Error(`mailbox: ${res.status}`);
  return (await res.json()) as Mail[];
}

/**
 * The newest email to `to` after `since` emails were already there, or the
 * newest of the new ones that `match` accepts.
 */
export async function nextMail(
  to: string,
  since: number,
  match: (mail: Mail) => boolean = () => true,
): Promise<Mail> {
  for (let i = 0; i < 60; i++) {
    const mails = await mailbox(to);
    const found = mails.slice(0, Math.max(0, mails.length - since)).find(match);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no new email for ${to}`);
}

export const mailCount = async (to: string) => (await mailbox(to)).length;

const watched = new WeakSet<Page>();
/**
 * Records the page's Content Security Policy violations from its next
 * navigation on; expectAccessible fails on any (the admin's _headers).
 */
async function watchCsp(page: Page): Promise<void> {
  if (watched.has(page)) return;
  watched.add(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __csp?: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      w.__csp?.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
}

/** Signs in on a page already at /sign-in (or sent there). */
export async function signInHere(page: Page, email: string): Promise<void> {
  await watchCsp(page);
  await page.getByLabel(t('signIn.email')).fill(email);
  const before = await mailCount(email);
  await page.getByRole('button', { name: t('signIn.send') }).click();
  const mail = await nextMail(email, before);
  const code = /\b(\d{6})\b/.exec(mail.text)?.[1];
  if (!code) throw new Error('no code in the sign-in email');
  await page.getByLabel(t('signIn.code')).fill(code);
  await page.getByRole('button', { name: t('signIn.submit') }).click();
  // Signed in once the admin has moved on from the sign-in screen.
  await page.waitForURL((url) => url.pathname !== '/sign-in');
}

export async function signIn(page: Page, email: string): Promise<void> {
  await watchCsp(page);
  await page.goto(`${API}/sign-in`);
  await signInHere(page, email);
}

/** The current code for an otpauth secret (RFC 6238, SHA-1, 30 s, 6 digits). */
export function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) {
    bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = (h[h.length - 1] ?? 0) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** No serious or critical WCAG 2.1 A/AA violations on what's on screen (phase-1-plan §7.3). */
export async function expectAccessible(page: Page, screen: string): Promise<void> {
  // Dialogs, panels and menus fade, zoom and slide in (shadcn/ui, ADR 0033).
  // Axe reads colours as painted, so a half-faded dialog would fail contrast:
  // let the opening animations end first. A loading placeholder's endless
  // pulse never ends, so it doesn't count.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const found = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)}`).join(' | ')}`,
    );
  expect(found, `accessibility on ${screen}`).toEqual([]);
  const csp = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
  expect(csp, `Content Security Policy on ${screen}`).toEqual([]);
}

/** Our JavaScript on a store page, compressed, stays under 50 KB (phase-3-plan §8). */
/**
 * One JavaScript budget for every page (theme-replacement-plan D1): what a
 * cold visit downloads before anything is tapped, gzipped. The theme is the
 * template's code as delivered, Alpine and its libraries included;
 * Lighthouse's limits on the preview (LCP, CLS, TBT) stay the deciding test.
 */
const SCRIPT_BUDGET = 80 * 1024;

/**
 * Astro inlines the theme's scripts into each page, so the budget is measured
 * on the rendered page: inline scripts plus any script files, gzipped. Meta's
 * and Google's tags load only after consent, and Turnstile only on the pages
 * that need it; they are not ours to count.
 */
/**
 * After Add to cart on a product page: the mini-cart panel opens on desktops,
 * and a note shows above the buy bar on phones.
 */
export async function expectAddedToCart(page: Page): Promise<void> {
  await expect(
    page.locator('[data-mini-cart][open], [data-added-toast]:not([hidden])'),
  ).toBeVisible();
}

/**
 * Checkout's Area field: types the area's name and picks it by ID from the
 * list, which also tells two areas of the same name apart.
 */
/**
 * Answers the cookie banner when the store shows one (a store with tracking
 * tags; on phones it covers the pinned checkout and Place order bars). The
 * answer holds for the rest of the browser context.
 */
export async function answerConsent(page: Page): Promise<void> {
  const consent = page.getByRole('region', { name: /^(Cookie consent|কুকি সম্মতি)$/ });
  // The banner's script shows it once the page has loaded.
  const shown = await consent
    .waitFor({ state: 'visible', timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (!shown) return;
  await consent.getByRole('button', { name: /^(Reject|প্রত্যাখ্যান করুন)$/ }).click();
  await expect(consent).toBeHidden();
}

export async function pickArea(
  page: Page,
  area: { name: string; id: number | string },
  /** The field's id prefix: `c` on checkout, `ad` in the account's address form. */
  prefix = 'c',
): Promise<void> {
  await page.locator(`#${prefix}-area-q`).fill(area.name);
  await page.locator(`#${prefix}-area-list [role="option"][data-area="${area.id}"]`).click();
  await expect(page.locator(`#${prefix}-area-field [data-area-chosen]`)).toBeVisible();
}

/**
 * The page's scripts and every module they import statically, each file
 * counted once, gzipped. Imports that wait for a tap (`import()`) are not
 * counted. Meta's and Google's tags load only after consent, and Turnstile
 * only on the pages that need it; they are not ours to count.
 */
export async function expectScriptBudget(page: Page, what: string): Promise<void> {
  const scripts = await page.evaluate(() =>
    [...document.querySelectorAll('script')]
      .filter((s) => !s.type || s.type === 'module' || s.type === 'text/javascript')
      .filter((s) => !s.src.startsWith('https://challenges.cloudflare.com/'))
      .map((s) => ({ src: s.src, text: s.textContent ?? '' })),
  );
  const seen = new Set<string>();
  const queue: { url: string; body?: string }[] = scripts.map((s) =>
    s.src ? { url: s.src } : { url: page.url(), body: s.text },
  );
  let bytes = 0;
  while (queue.length) {
    const next = queue.shift();
    if (!next) break;
    let body = next.body;
    if (body === undefined) {
      if (seen.has(next.url)) continue;
      seen.add(next.url);
      body = (await (await page.request.get(next.url)).body()).toString('utf8');
    }
    bytes += gzipSync(Buffer.from(body), { level: 9 }).length;
    for (const m of body.matchAll(STATIC_IMPORT)) {
      const url = new URL(m[1] as string, next.url).href;
      if (new URL(url).origin === new URL(page.url()).origin && !seen.has(url)) queue.push({ url });
    }
  }
  expect(bytes, `JavaScript on ${what} (gzip bytes)`).toBeLessThan(SCRIPT_BUDGET);
}

/** `import x from "./a.js"`, `import "./b.js"`, `export * from "./c.js"`; not `import("./d.js")`. */
const STATIC_IMPORT = /\b(?:import|export)\s*(?:[^'"();]*?\bfrom\s*)?["']([^"']+\.m?js)["']/g;

/** A solid-colour PNG, for the image upload (the admin resizes it like a phone photo). */
export function pngImage(width: number, height: number, rgb: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill(rgb).flat())]);
  const pixels = deflateSync(Buffer.concat(Array(height).fill(row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface NewStore {
  name: string;
  slug: string;
  ownerEmail: string;
  ownerName: string;
  kind?: 'client' | 'demo' | 'test';
  /** Part of the plan's name as the list shows it; no plan when left out. */
  plan?: string;
  preset?: 'general' | 'fashion' | 'grocery';
}

/** Platform → New store, step by step on a phone, all at once on a desktop (phase-5b-plan §3.2). */
export async function createStore(page: Page, store: NewStore): Promise<void> {
  await page.goto(`${API}/platform`);
  await page.getByRole('link', { name: t('newStore.title') }).click();
  await expect(page.getByRole('heading', { name: t('newStore.title'), level: 1 })).toBeVisible();
  const next = async () => {
    const button = page.getByRole('button', { name: t('newStore.next') });
    if (await button.isVisible()) await button.click();
  };
  await page.getByLabel(t('store.name')).fill(store.name);
  await page.getByLabel(t('tenants.slug')).fill(store.slug);
  // "<slug>.<store domain> is free", whatever the store domain is here.
  const [before = '', after = ''] = t('newStore.slugFree', { host: '\u0000' }).split('\u0000');
  const literal = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await expect(
    page.getByText(
      new RegExp(`^${literal(before)}${literal(store.slug)}\\.\\S+${literal(after)}$`),
    ),
  ).toBeVisible();
  // Kind, plan and starting design are radio cards (ADR 0034).
  if (store.kind)
    await page.getByRole('radio', { name: t(`kind.${store.kind}` as Key), exact: true }).check();
  await expectAccessible(page, 'new store');
  await next();
  await page.getByLabel(t('tenants.ownerEmail')).fill(store.ownerEmail);
  await page.getByLabel(t('tenants.ownerName')).fill(store.ownerName);
  await next();
  if (store.plan) {
    await page.getByRole('radio', { name: new RegExp(`^${literal(store.plan)}`) }).check();
    await expect(page.getByLabel(t('newStore.billingDay'))).toBeVisible();
  }
  await next();
  if (store.preset)
    await page
      .getByRole('radio', { name: t(`preset.${store.preset}` as Key), exact: true })
      .check();
  await page.getByRole('button', { name: t('newStore.create') }).click();
  // Creating a store seeds its defaults and preset catalog: on a preview,
  // which has no Hyperdrive, that alone takes a few seconds.
  await expect(page.getByRole('heading', { name: store.name })).toBeVisible({ timeout: 30_000 });
}

/**
 * Picks from the admin's searchable select (a combobox that opens a list):
 * by an option's value, its exact name, or its place in the list.
 */
/**
 * Adds a product to an order, a purchase order or a count: the dashed
 * "Add a product" row opens a search box, and the match is picked from the
 * list under it (ADR 0034).
 */
export async function addProduct(scope: Page | Locator, title: string): Promise<void> {
  await scope.getByRole('button', { name: t('order.addProduct'), exact: true }).click();
  const page = 'page' in scope ? scope.page() : scope;
  await page.getByRole('searchbox', { name: t('order.searchProducts') }).fill(title);
  await page
    .getByRole('listbox', { name: t('order.searchResults') })
    .getByRole('option', { name: new RegExp(title) })
    .click();
}

export async function choose(
  trigger: Locator,
  pick: { value: string } | { label: string } | { index: number },
): Promise<void> {
  // Short selects stay native on phones (components/ui/select.tsx).
  if (await trigger.evaluate((el) => el instanceof HTMLSelectElement)) {
    await trigger.selectOption(
      'value' in pick
        ? pick.value
        : 'label' in pick
          ? { label: pick.label }
          : { index: pick.index },
    );
    return;
  }
  await trigger.click();
  const list = trigger.page().getByRole('listbox');
  const option =
    'value' in pick
      ? list.locator(`[role="option"][data-value="${pick.value}"]`)
      : 'label' in pick
        ? list.getByRole('option', { name: pick.label, exact: true })
        : list.getByRole('option').nth(pick.index);
  await option.click();
  await expect(list).toBeHidden();
}
