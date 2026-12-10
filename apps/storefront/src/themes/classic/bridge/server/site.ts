// The template's `site` data (its data/site.json), built from the store's
// layout for the current request: name, logo, favicon, colour, languages,
// the category and primary menus, and the footer (theme-replacement-plan §7).
import type { StoreCategory } from '@managemind/core';
import { fileFor } from '../../../../lib/page';
import { href } from '../../../../lib/links';
import { memo, pageCtx } from '../../../../lib/request-scope';
import type { PageContext } from '../../../../lib/page';

export interface MenuItem {
  name: string;
  url: string;
  target: string | null;
  icon?: string | null;
  sub?: SubMenu | null;
}

export type SubMenu =
  | { type: 'dropdown'; items: MenuItem[] }
  | {
      type: 'fluid';
      background: string | null;
      items: {
        name: string;
        url: string;
        target: string | null;
        items: { name: string; url: string }[];
      }[];
    };

export interface FooterColumn {
  title: string;
  items: { name: string; url: string; target: string | null }[];
}

export interface Site {
  storeName: string;
  storeTagline: string | null;
  description: string | null;
  favicon: string | null;
  font: string;
  themeColor: string;
  welcomeText: string;
  locales: Record<string, { name: string }>;
  locale: string;
  currencies: string[];
  currency: string;
  logo: string | null;
  mostSearchedKeywords: string[];
  searchCategories: { slug: string; name: string }[];
  categoryMenu: MenuItem[];
  primaryMenu: MenuItem[];
  footer: {
    newsletter: boolean;
    logo: string | null;
    tagline: string;
    social: { url: string; title: string; icon: string }[];
    cols: FooterColumn[];
    email: string | null;
    address: string | null;
    copyright: string;
    payment: string | null;
    phone: string | null;
  };
  freeShippingMinAmount: number | null;
  newsletterEnabled: boolean;
  newsletterBgImage: string | null;
  privacyPageUrl: string | null;
  cookieBarEnabled: boolean;
  blogEnabled: boolean;
  /** Stars and reviews: off until reviews are built (theme-replacement-plan D4). */
  reviewsEnabled: boolean;
  productPageBanner: { url: string; target: string; image: string } | null;
}

const LANGUAGE_NAMES = { bn: 'বাংলা', en: 'English' } as const;
const SOCIAL_TITLES: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  twitter: 'X',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A theme image's URL at about `width` pixels wide. */
export function imageUrl(ctx: PageContext, mediaId: string | null | undefined, width = 1600) {
  const image = ctx.image(mediaId);
  return image ? fileFor(image, width) : null;
}

export const categoryUrl = (ctx: PageContext, category: { slug: string }) =>
  href(ctx.link, { kind: 'category', slug: category.slug });

/** The category menu: the chosen top-level categories (all of them when none were chosen). */
function categoryMenu(ctx: PageContext): MenuItem[] {
  const all = ctx.layout.categories;
  const children = (id: string) => all.filter((c) => c.parentId === id);
  const chosen = ctx.theme.menus.categories;
  const top: { category: StoreCategory; icon: string | null; panel: string | null }[] =
    chosen.length
      ? chosen.flatMap((m) => {
          const category = all.find((c) => c.id === m.id && c.parentId === null);
          return category
            ? [{ category, icon: m.icon, panel: imageUrl(ctx, m.panelMediaId, 800) }]
            : [];
        })
      : all
          .filter((c) => c.parentId === null)
          .map((category) => ({ category, icon: null, panel: null }));

  return top.map(({ category, icon, panel }) => {
    const subs = children(category.id);
    const link = (c: StoreCategory) => ({ name: c.name, url: categoryUrl(ctx, c) });
    let sub: SubMenu | null = null;
    if (subs.some((s) => children(s.id).length > 0)) {
      sub = {
        type: 'fluid',
        background: panel,
        items: subs.map((s) => ({ ...link(s), target: '_self', items: children(s.id).map(link) })),
      };
    } else if (subs.length) {
      sub = { type: 'dropdown', items: subs.map((s) => ({ ...link(s), target: '_self' })) };
    }
    return { ...link(category), target: '_self', icon, sub };
  });
}

function build(ctx: PageContext): Site {
  const { layout, theme } = ctx;
  const profile = layout.store.profile;
  const logo = imageUrl(ctx, theme.tokens.logoMediaId, 400);
  const pageUrl = (slug: string) => href(ctx.link, { kind: 'page', slug });
  const privacy = layout.pages.find((p) => p.kind === 'privacy');
  const address = profile.address
    ? [profile.address.line1, profile.address.line2, profile.address.city]
        .filter(Boolean)
        .join(', ')
    : null;
  const banner = theme.pages.product.banner;
  const bannerImage = imageUrl(ctx, banner?.mediaId, 600);
  const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Dhaka' }).format(
    new Date(),
  );

  return {
    storeName: layout.store.name,
    storeTagline: null,
    description: null,
    favicon: imageUrl(ctx, theme.tokens.faviconMediaId, 64),
    font: theme.tokens.font === 'poppins' ? 'Poppins' : 'system-ui',
    themeColor: theme.tokens.primary,
    welcomeText: ctx.t('layout.welcome', { store: layout.store.name }),
    locales: LANGUAGE_NAMES,
    locale: ctx.locale,
    currencies: [],
    currency: 'BDT',
    logo,
    mostSearchedKeywords: [],
    searchCategories: layout.categories
      .filter((c) => c.parentId === null)
      .map((c) => ({ slug: c.slug, name: c.name })),
    categoryMenu: categoryMenu(ctx),
    primaryMenu: theme.menus.primary.flatMap((item) => {
      const url = ctx.themeLink(item.link);
      const name = ctx.text(item.label);
      return url && name
        ? [{ name, url, target: item.link.type === 'url' ? '_blank' : '_self', icon: null, sub: null }]
        : [];
    }),
    footer: {
      newsletter: false,
      logo,
      tagline: ctx.text(theme.footer.tagline),
      social: theme.footer.social.map((s) => ({
        url: s.url,
        title: SOCIAL_TITLES[s.network] ?? s.network,
        icon: s.network,
      })),
      cols: [
        {
          title: ctx.t('footer.pages'),
          items: layout.pages.map((p) => ({ name: p.title, url: pageUrl(p.slug), target: '_self' })),
        },
      ],
      email: profile.contactEmail ?? null,
      address,
      copyright: escapeHtml(ctx.t('footer.rights', { year, store: layout.store.name })),
      payment: null,
      phone: profile.contactPhone ?? null,
    },
    freeShippingMinAmount: null,
    newsletterEnabled: false,
    newsletterBgImage: null,
    privacyPageUrl: privacy ? pageUrl(privacy.slug) : null,
    // The consent banner shows only where there are tags to consent to.
    cookieBarEnabled: Boolean(layout.storefront.tracking.metaPixelId || layout.storefront.tracking.ga4Id),
    blogEnabled: false,
    reviewsEnabled: false,
    productPageBanner:
      banner && bannerImage
        ? {
            url: ctx.themeLink(banner.link) ?? '#',
            target: banner.newTab ? '_blank' : '_self',
            image: bannerImage,
          }
        : null,
  };
}

/** The current request's site data. */
export const currentSite = (): Site => memo('classic.site', () => build(pageCtx()));
