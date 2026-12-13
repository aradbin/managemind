// The home page's sections in the template's shapes (its data/home.json),
// one entry per section of the store's theme, in the theme's order
// (theme-replacement-plan §4). The Home template renders each with the
// template's component for its type. Product tabs carry their sources and
// the first tab's products (D3), which the bridge answers from without a
// request (bridge/routes/home.ts).
import type { HomeData, ProductCard } from '@managemind/core';
import type { ThemeBanner, ThemeSection } from '@managemind/shared/storefront';
import { price } from '../../../../lib/format';
import { href } from '../../../../lib/links';
import { fileFor, type PageContext } from '../../../../lib/page';
import { memo, pageCtx } from '../../../../lib/request-scope';
import { type FleetCard, type Fmt, fleetCard } from '../fleet';
import { categoryUrl, imageUrl } from './site';

export interface Banner {
  url: string;
  target: '_self' | '_blank';
  image: string;
}

/** A tab's source as the bridge's tab route takes it (`/api/tabs?source=`). */
export type TabSourceKey = string | null;

/** What the browser needs for a section's tabs (FleetCart.data.home[sectionId]). */
export interface SectionTabs {
  /** Per tab: its source, or null for a source the browser draws (recently viewed). */
  sources: (TabSourceKey | 'recently_viewed')[];
  /** The first tab's products, sent with the page. */
  first: FleetCard[];
  /** Per tab: the full list's page (its "View all" link), or null when it has none. */
  links: (string | null)[];
}

export type HomeSection =
  | {
      type: 'slider';
      id: string;
      slider: {
        speed: number;
        autoplay: boolean;
        autoplaySpeed: number;
        dots: boolean;
        arrows: boolean;
        slides: {
          url: string;
          image: string;
          direction: 'left' | 'right';
          caption1: string;
          caption2: string;
        }[];
      };
      sliderBanners: Banner[];
    }
  | { type: 'features'; id: string; features: { icon: string; title: string; subtitle: string }[] }
  | {
      type: 'featured_categories';
      id: string;
      section: {
        title: string;
        subtitle: string;
        categories: { name: string; url: string; logo: { path: string } | null }[];
      };
    }
  | { type: 'banners_full'; id: string; section: { background: string; banners: Banner[] } }
  | { type: 'banners'; id: string; banners: Banner[]; span?: string; padding: string }
  | { type: 'product_tabs_above'; id: string; tabs: string[] }
  | { type: 'product_tabs_right'; id: string; section: { title: string; tabs: string[] } }
  | { type: 'product_grid'; id: string; tabs: string[] }
  | {
      type: 'top_brands';
      id: string;
      brands: { url: string; name: string; logo: string }[];
      /** The page of every brand: the section's "All brands" link. */
      allBrands: string;
    };

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** `**word**` → `<b>word</b>`, the rest escaped: the template's caption markup. */
export const captionHtml = (text: string) =>
  escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

/** The page's money and text for the FleetCart mappers, on the server. */
export const serverFmt = (ctx: PageContext): Fmt => ({
  money: (poisha) => price(poisha, ctx.d),
  pick: (text) => ctx.text(text),
});

function banner(ctx: PageContext, b: ThemeBanner, width: number): Banner {
  return {
    url: ctx.themeLink(b.link) ?? '#',
    target: b.newTab ? '_blank' : '_self',
    image: imageUrl(ctx, b.mediaId, width) ?? '',
  };
}

const sourceKey = (s: ThemeSection & { type: 'product_tabs' }) =>
  s.tabs.map((t) =>
    t.source.type === 'category' || t.source.type === 'collection'
      ? `${t.source.type}:${t.source.id}`
      : t.source.type,
  );

/** A tab's full list: the shop sorted the same way, or its category or collection page. */
function tabLink(
  ctx: PageContext,
  home: HomeData,
  t: (ThemeSection & { type: 'product_tabs' })['tabs'][number],
): string | null {
  const shop = href(ctx.link, { kind: 'search' });
  const src = t.source;
  switch (src.type) {
    case 'newest':
      return `${shop}?sort=newest`;
    case 'best_selling':
      return `${shop}?sort=best_selling`;
    case 'on_sale':
      return `${shop}?sale=1&sort=newest`;
    case 'category': {
      const c = ctx.layout.categories.find((x) => x.id === src.id);
      return c ? categoryUrl(ctx, c) : null;
    }
    case 'collection': {
      const slug = home.collections?.[src.id];
      return slug ? href(ctx.link, { kind: 'collection', slug }) : null;
    }
    default:
      return null;
  }
}

/** The template's column spans and image heights per banner style. */
const COLUMNS = {
  columns_2: { span: 'md:col-span-9', padding: 'pb-[31%]', width: 1000 },
  columns_3: { span: 'md:col-span-6', padding: 'pb-[40%]', width: 700 },
  columns_1: { span: undefined, padding: 'pb-[22%]', width: 1600 },
} as const;

export interface HomeView {
  sections: HomeSection[];
  /** FleetCart.data.home: each tab section's sources and first products, by section ID. */
  tabs: Record<string, SectionTabs>;
}

/** The theme's sections, in order, with their data. */
export function homeView(ctx: PageContext, home: HomeData): HomeView {
  const fmt = serverFmt(ctx);
  const cards = (list: ProductCard[] | undefined) => (list ?? []).map((c) => fleetCard(fmt, c));
  const tabs: Record<string, SectionTabs> = {};
  const sections: HomeSection[] = [];

  for (const s of ctx.theme.sections) {
    switch (s.type) {
      case 'slider':
        sections.push({
          type: 'slider',
          id: s.id,
          slider: {
            speed: s.speed,
            autoplay: s.autoplay,
            autoplaySpeed: s.autoplaySpeed,
            dots: s.dots,
            arrows: s.arrows,
            slides: s.slides.map((slide) => ({
              url: ctx.themeLink(slide.link) ?? '#',
              image: imageUrl(ctx, slide.mediaId, 1600) ?? '',
              direction: slide.direction,
              caption1: captionHtml(ctx.text(slide.caption1)),
              caption2: ctx.text(slide.caption2),
            })),
          },
          sliderBanners: s.banners.map((b) => banner(ctx, b, 600)),
        });
        break;
      case 'features':
        sections.push({
          type: 'features',
          id: s.id,
          features: s.items.map((f) => ({
            icon: f.icon,
            title: ctx.text(f.title),
            subtitle: ctx.text(f.subtitle),
          })),
        });
        break;
      case 'featured_categories': {
        const list = home.categories[s.id] ?? [];
        if (!list.length) break;
        sections.push({
          type: 'featured_categories',
          id: s.id,
          section: {
            title: ctx.text(s.title),
            subtitle: ctx.text(s.subtitle),
            categories: list.map((c) => {
              const file = c.image?.files.find((f) => f.width >= 100) ?? c.image?.files.at(-1);
              return {
                name: c.name,
                url: categoryUrl(ctx, c),
                logo: file ? { path: `/media/${file.file}` } : null,
              };
            }),
          },
        });
        tabs[s.id] = {
          sources: list.map((c) => `category:${c.id}`),
          first: cards(home.tabs[s.id]),
          links: list.map((c) => categoryUrl(ctx, c)),
        };
        break;
      }
      case 'banners':
        if (s.style === 'full_width_3') {
          sections.push({
            type: 'banners_full',
            id: s.id,
            section: {
              background: imageUrl(ctx, s.backgroundMediaId, 1920) ?? '',
              banners: s.banners.map((b, i) => banner(ctx, b, i === 1 ? 1000 : 500)),
            },
          });
        } else {
          const c = COLUMNS[s.style];
          sections.push({
            type: 'banners',
            id: s.id,
            banners: s.banners.map((b) => banner(ctx, b, c.width)),
            span: c.span,
            padding: c.padding,
          });
        }
        break;
      case 'product_tabs':
      case 'product_grid': {
        const names = s.tabs.map((t) => ctx.text(t.title));
        tabs[s.id] = {
          sources: sourceKey(s as never),
          first: cards(home.tabs[s.id]),
          links: s.tabs.map((t) => tabLink(ctx, home, t)),
        };
        if (s.type === 'product_grid')
          sections.push({ type: 'product_grid', id: s.id, tabs: names });
        else if (s.style === 'right')
          sections.push({
            type: 'product_tabs_right',
            id: s.id,
            section: { title: ctx.text(s.title), tabs: names },
          });
        else sections.push({ type: 'product_tabs_above', id: s.id, tabs: names });
        break;
      }
      case 'top_brands': {
        const brands = (home.brands?.[s.id] ?? []).flatMap((b) =>
          b.logo
            ? [
                {
                  url: href(ctx.link, { kind: 'brand', slug: b.slug }),
                  name: b.name,
                  logo: fileFor(b.logo, 320),
                },
              ]
            : [],
        );
        if (brands.length)
          sections.push({
            type: 'top_brands',
            id: s.id,
            brands,
            allBrands: href(ctx.link, { kind: 'brands' }),
          });
        break;
      }
    }
  }
  return { sections, tabs };
}

/**
 * The template's `home` data outside the home page: the product page shows
 * the store's features beside the product, from the theme's first features
 * section.
 */
export const currentHome = (): { features: { icon: string; title: string; subtitle: string }[] } =>
  memo('classic.home', () => {
    const ctx = pageCtx();
    const first = ctx.theme.sections.find((s) => s.type === 'features');
    return {
      features:
        first?.type === 'features'
          ? first.items.map((f) => ({
              icon: f.icon,
              title: ctx.text(f.title),
              subtitle: ctx.text(f.subtitle),
            }))
          : [],
    };
  });
