// The template's `site` data (its data/site.json), built from the store's
// layout for the current request: name, logo, favicon, colour, languages,
// the category and primary menus, and the footer (theme-replacement-plan §7).
import type { StoreCategory } from '@managemind/core';
import { number } from '../../../../lib/format';
import { href } from '../../../../lib/links';
import type { PageContext } from '../../../../lib/page';
import { fileFor } from '../../../../lib/page';
import { memo, pageCtx } from '../../../../lib/request-scope';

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
    payments: { image: string; name: string }[];
    phone: string | null;
  };
  freeShippingMinAmount: number | null;
  newsletterEnabled: boolean;
  newsletterBgImage: string | null;
  privacyPageUrl: string | null;
  cookieBarEnabled: boolean;
  blogEnabled: boolean;
  /** Shopper accounts are on: the account and sign-in links show. */
  accounts: boolean;
  /** Stars and reviews: off until reviews are built (theme-replacement-plan D4). */
  reviewsEnabled: boolean;
  productPageBanner: { url: string; target: string; image: string } | null;
}

const LANGUAGE_NAMES = { bn: { name: 'বাংলা' }, en: { name: 'English' } } as const;
const SOCIAL_TITLES: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  twitter: 'X',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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
  const year = number(
    Number(
      new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Dhaka' }).format(new Date()),
    ),
    ctx.d,
  ).replace(/[,،]/g, '');
  type BusinessKey = 'footer.businessName' | 'footer.tradeLicense' | 'footer.dbid' | 'footer.bin';
  const business = (
    [
      ['footer.businessName', profile.businessName],
      ['footer.tradeLicense', profile.tradeLicense],
      ['footer.dbid', profile.dbid],
      ['footer.bin', profile.bin],
    ] as [BusinessKey, string | null | undefined][]
  ).filter((e): e is [BusinessKey, string] => Boolean(e[1]));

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
        ? [
            {
              name,
              url,
              target: item.link.type === 'url' ? '_blank' : '_self',
              icon: null,
              sub: null,
            },
          ]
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
      // The template's two menu columns: Shop (top-level categories) and
      // Help (tracking, the account, the store's pages, legal ones included).
      cols: [
        {
          title: ctx.t('footer.shop'),
          items: layout.categories
            .filter((c) => c.parentId === null)
            .slice(0, 8)
            .map((c) => ({ name: c.name, url: categoryUrl(ctx, c), target: '_self' })),
        },
        {
          title: ctx.t('footer.help'),
          items: [
            { name: ctx.t('track.title'), url: href(ctx.link, { kind: 'track' }), target: '_self' },
            ...(layout.shop.accounts
              ? [
                  {
                    name: ctx.t('nav.account'),
                    url: href(ctx.link, { kind: 'account' }),
                    target: '_self',
                  },
                ]
              : []),
            ...layout.pages.map((p) => ({ name: p.title, url: pageUrl(p.slug), target: '_self' })),
          ],
        },
      ],
      email: profile.contactEmail ?? null,
      address,
      // The business details the payment gateways ask for, after the copyright.
      copyright: [
        escapeHtml(ctx.t('footer.rights', { year, store: layout.store.name })),
        ...business.map(([key, value]) => `${escapeHtml(ctx.t(key))}: ${escapeHtml(value)}`),
      ].join(' · '),
      // The ways to pay, as the template's payment images.
      payments: [
        ...(layout.shop.pay.cod
          ? [{ image: '/build/assets/payment-cod.svg', name: ctx.t('footer.cod') }]
          : []),
        ...(layout.shop.pay.online
          ? [
              { image: '/build/assets/payment-bkash.svg', name: ctx.t('footer.bkash') },
              { image: '/build/assets/payment-nagad.svg', name: ctx.t('footer.nagad') },
              { image: '/build/assets/payment-visa.svg', name: 'Visa' },
              { image: '/build/assets/payment-mastercard.svg', name: 'Mastercard' },
            ]
          : []),
      ],
      phone: profile.contactPhone ?? null,
    },
    freeShippingMinAmount: null,
    newsletterEnabled: false,
    newsletterBgImage: null,
    privacyPageUrl: privacy ? pageUrl(privacy.slug) : null,
    // The consent banner shows only where there are tags to consent to.
    cookieBarEnabled: Boolean(
      layout.storefront.tracking.metaPixelId || layout.storefront.tracking.ga4Id,
    ),
    blogEnabled: false,
    accounts: layout.shop.accounts,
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

/**
 * The current page in another language (the page's hreflang alternates, as
 * the Layout records them), else that language's home page.
 */
export function languageUrl(locale: string): string {
  const ctx = pageCtx();
  const alternates = memo<{ locale: string; url: string }[]>('classic.languages', () => []);
  return (
    alternates.find((a) => a.locale === locale)?.url ??
    href({ ...ctx.link, locale: locale as typeof ctx.locale }, { kind: 'home' })
  );
}
