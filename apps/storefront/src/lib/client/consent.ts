// The shopper's cookie choice (phase-3-plan §3.10): a first-party cookie,
// kept six months, read only by the page's own scripts. No Meta or Google
// script loads before "Accept"; a page being prerendered waits until it is
// shown, so a page never seen sends nothing.

export type Choice = 'granted' | 'denied';

const SIX_MONTHS = 180 * 86_400;

/** The choice in a cookie header, or null when none was made. */
export const readChoice = (cookie: string): Choice | null =>
  (/(?:^|;\s*)mm_consent=(granted|denied)/.exec(cookie)?.[1] as Choice | undefined) ?? null;

/** The cookie that keeps the choice. */
export const choiceCookie = (value: Choice, secure: boolean) =>
  `mm_consent=${value}; Path=/; Max-Age=${SIX_MONTHS}; SameSite=Lax${secure ? '; Secure' : ''}`;

export const choice = (): Choice | null => readChoice(document.cookie);

export function remember(value: Choice): void {
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing in Safari and Firefox
  document.cookie = choiceCookie(value, location.protocol === 'https:');
}

/** Runs `fn` once the page is really shown: now, or when a prerendered page is opened. */
export function whenShown(fn: () => void): void {
  const doc = globalThis.document as (Document & { prerendering?: boolean }) | undefined;
  if (doc?.prerendering) {
    document.addEventListener('prerenderingchange', () => fn(), { once: true });
  } else fn();
}

/** Resolves once the page is really shown: the bridge's requests wait for it (D10). */
export const shown = (): Promise<void> => new Promise((resolve) => whenShown(resolve));
