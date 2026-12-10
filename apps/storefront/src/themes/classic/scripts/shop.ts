// What the shopper pages' scripts share (phase-4-plan §3.16, §8): calls to
// /api/* on the store's own host, the page's messages and digits (each page
// carries the strings its scripts need, so no message file is downloaded),
// prices formatted like the server's, and small DOM helpers that only ever
// set text, never HTML. Plain TypeScript, no framework.

export interface ShopConfig {
  locale: 'bn' | 'en';
  numerals: 'bengali' | 'latin';
  /** The language prefix for links ('' or '/en'). */
  prefix: string;
  /** Messages by key; plural ones as both forms. */
  msg: Record<string, string | { one: string; other: string }>;
  links: {
    home: string;
    cart: string;
    checkout: string;
    thanks: string;
    track: string;
    account: string;
    terms: string | null;
  };
  shop: { accounts: boolean; termsCheckbox: boolean; email: 'optional' | 'required' | 'hidden' };
  /** The store's WhatsApp number (E.164), when its chat buttons are on. */
  whatsapp?: string | null;
  geo?: string;
  /** The cart and checkout: what the store promises (ShopPage.astro). */
  facts?: ShopFactsView | null;
  /** The store's phone, formatted, for "Questions? …". */
  phone?: string | null;
  /** The same phone as dialled, for tel: links. */
  tel?: string | null;
}

export interface ShopFactsView {
  /** Active delivery zones in the page's language, in the store's order. */
  zones: { name: string; fee: number; estimate: string | null }[];
  cod: boolean;
  online: boolean;
  /** Days to ask for a return, when shoppers can. */
  returnDays: number | null;
}

import { createApi, ShopError } from '../../../lib/client/api';
import { createFormat, type Localized } from '../../../lib/client/format';

export type { Localized };
export { ShopError };

export function config(): ShopConfig {
  const el = document.getElementById('mm-shop');
  return JSON.parse(el?.textContent ?? '{}') as ShopConfig;
}

const cfg = config();
const format = createFormat({ locale: cfg.locale, numerals: cfg.numerals, msg: cfg.msg });

/** A message with {placeholders} filled; digits in the store's numerals; plurals by {count}. */
export const t = format.t;
export const digits = format.digits;
/** "৳1,250" or "৳1,250.50", like the server's price() (whole taka show no decimals). */
export const money = format.money;
export const pick = format.pick;
export { format };

export const path = (p: string) => `${cfg.prefix}${p}` || '/';

/** A JSON call to /api/* ; problems come back as ShopError with their code. */
export const api = createApi(cfg.locale);

/** An element with text and attributes; children are nodes or text. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'text') node.textContent = String(v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  add(node, ...children);
  return node;
}

/**
 * Appends children. Not Element.append: these scripts are type-checked with
 * Workers' types too, whose HTMLRewriter Element has its own append.
 */
export function add(parent: Node, ...children: (Node | string | null | undefined | false)[]): void {
  for (const c of children) {
    if (c) parent.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

/** Replaces a node's children. */
export function fill(
  parent: Node,
  ...children: (Node | string | null | undefined | false)[]
): void {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
  add(parent, ...children);
}

/** The header's cart count, from the API's answer (the cookie keeps it for the next page). */
export function setCount(n: number) {
  for (const badge of document.querySelectorAll<HTMLElement>('[data-cart-count]')) {
    badge.textContent = digits(String(n));
    badge.hidden = n === 0;
  }
}

export { imageUrl } from '../../../lib/client/api';

/** The tag loader, once the shopper has agreed (consent.ts sets it). */
export const tracker = () =>
  (window as unknown as { mmTracker?: import('../../../lib/client/events').Tracker }).mmTracker ??
  null;
