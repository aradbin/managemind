// One sitemap (phase-3-plan §3.6): every published product, category,
// collection, brand or page, each with its other language as an xhtml:link.
// The pages part also lists the categories, brands and contact pages
// (theme-replacement-plan D5).

import { env } from 'cloudflare:workers';
import type { SitemapEntry } from '@managemind/core';
import type { Locale } from '@managemind/shared/i18n';
import {
  INDEX_PATHS,
  type IndexKind,
  SITEMAP_PARTS,
  type SitemapPart,
  type StoreRoute,
  storePath,
} from '@managemind/shared/storefront/urls';
import type { APIRoute } from 'astro';
import { CACHE_TAGS_HEADER } from '../lib/cache';

const KIND: Record<SitemapPart, Exclude<StoreRoute['kind'], 'home' | 'search'>> = {
  products: 'product',
  categories: 'category',
  collections: 'collection',
  brands: 'brand',
  pages: 'page',
};

const escapeXml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c,
  );

export const GET: APIRoute = async ({ locals, params, url }) => {
  const part = SITEMAP_PARTS.find((p) => p === params.part);
  const { store } = locals;
  if (!part || !store) return new Response('Not found', { status: 404 });
  const res = await env.API.fetch(`https://api.internal/v1/store/sitemap/${part}`, {
    headers: { 'x-forwarded-host': locals.host, 'x-request-id': locals.requestId },
  });
  if (!res.ok) return new Response('Unavailable', { status: 503 });
  const data = (await res.json()) as { defaultLocale: Locale; entries: SitemapEntry[] };
  const origin = env.ENVIRONMENT === 'production' ? `https://${store.primaryHost}` : url.origin;
  const at = (route: StoreRoute, locale: Locale) =>
    `${origin}${storePath(route, locale, data.defaultLocale)}`;
  const entry = (route: (l: Locale) => StoreRoute, locales: Locale[], lastmod: string | null) => {
    const links = locales.map(
      (l) =>
        `    <xhtml:link rel="alternate" hreflang="${l}" href="${escapeXml(at(route(l), l))}"/>`,
    );
    return locales.map(
      (l) =>
        `  <url>\n    <loc>${escapeXml(at(route(l), l))}</loc>\n${lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : ''}${locales.length > 1 ? `${links.join('\n')}\n` : ''}  </url>`,
    );
  };
  const indexes =
    part === 'pages'
      ? (Object.keys(INDEX_PATHS) as IndexKind[]).flatMap((kind) =>
          entry(() => ({ kind }), ['bn', 'en'], null),
        )
      : [];
  const urls = [
    ...indexes,
    ...data.entries.flatMap((e) =>
      entry(
        (l) => ({ kind: KIND[part], slug: e.slugs[l] as string }) as StoreRoute,
        (['bn', 'en'] as const).filter((l) => e.slugs[l]),
        e.updatedAt.slice(0, 10),
      ),
    ),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      [CACHE_TAGS_HEADER]: res.headers.get('x-cache-tags') ?? '',
    },
  });
};
