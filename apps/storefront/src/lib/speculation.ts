// Speculation Rules (theme-replacement-plan D10): the browser fetches a
// store page's HTML when a link is hovered or lingered on (prefetch,
// moderate) and renders it in advance only as a tap begins (prerender,
// conservative). Only pages cached for everyone: the home page, products,
// listings, brands, static pages, the contact page. Never the API, the
// cart, checkout, account, tracking, the confirm link, compare, the
// preview or orders: they are per shopper, and none of their paths match.
// Browsers without the API ignore the script.
import { LOCALES } from '@managemind/shared/i18n';
import { INDEX_PATHS, ROUTE_SEGMENTS } from '@managemind/shared/storefront/urls';

/** URL patterns of the cacheable pages, with or without a language prefix. */
export function speculationPatterns(): string[] {
  const locale = `:lang(${LOCALES.join('|')})`;
  const prefix = `/{${locale}/}?`;
  const slugged = Object.values(ROUTE_SEGMENTS).map((segment) => `${prefix}${segment}/*`);
  const index = Object.values(INDEX_PATHS).map((path) => `${prefix}${path}`);
  return [`/{${locale}}?`, ...slugged, ...index];
}

export function speculationRules(): string {
  const where = {
    and: [
      { href_matches: speculationPatterns() },
      { not: { selector_matches: '[rel~=nofollow], [target=_blank], [download]' } },
    ],
  };
  return JSON.stringify({
    prefetch: [{ source: 'document', where, eagerness: 'moderate' }],
    prerender: [{ source: 'document', where, eagerness: 'conservative' }],
  });
}
