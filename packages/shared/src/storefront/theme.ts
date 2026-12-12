// Themes (phase-3-plan §3.4, theme-replacement-plan D6, D7). A theme is a
// folder of templates in the storefront plus these typed settings: the
// tokens a store edits, menus, the footer's links, the homepage's sections
// and a few settings for the fixed page templates. Stored as `theme`
// (published) and `themeDraft` in the store's settings JSON.
import { z } from 'zod';
import { cleanText } from '../catalog/text';
import { contrastRatio, MIN_TEXT_CONTRAST } from './contrast';

export const THEME_NAMES = ['classic'] as const;
export const THEME_PRESETS = ['general'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];
export const MAX_SECTIONS = 16;

/** `#rrggbb`, stored lowercase. */
const color = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'a colour like #1a2b3c')
  .transform((c) => c.toLowerCase());

/** Text in each language; the storefront falls back to the store's default language. */
const localized = (max: number) =>
  z
    .object({
      bn: z.string().transform(cleanText).pipe(z.string().max(max)).optional(),
      en: z.string().transform(cleanText).pipe(z.string().max(max)).optional(),
    })
    .strict()
    .transform((v) => ({
      ...(v.bn ? { bn: v.bn } : {}),
      ...(v.en ? { en: v.en } : {}),
    }));
export type Localized = { bn?: string; en?: string };

/** Where a button or banner goes: a store page by ID (its slug can change), or a URL. */
export const themeLink = z.discriminatedUnion('type', [
  z.object({ type: z.literal('category'), id: z.uuid() }).strict(),
  z.object({ type: z.literal('collection'), id: z.uuid() }).strict(),
  z.object({ type: z.literal('product'), id: z.uuid() }).strict(),
  z.object({ type: z.literal('page'), id: z.uuid() }).strict(),
  z.object({ type: z.literal('search'), q: z.string().trim().min(1).max(100) }).strict(),
  z
    .object({
      type: z.literal('url'),
      url: z.url({ protocol: /^https$/ }).max(2048),
    })
    .strict(),
]);
export type ThemeLink = z.infer<typeof themeLink>;

/**
 * A line-awesome icon class, as FleetCart's admin stores it: `las la-truck`
 * (solid), `lar` (regular) or `lab` (brands).
 */
export const lineIcon = z
  .string()
  .trim()
  .regex(/^la[srb] la-[a-z0-9-]{1,40}$/, 'an icon like "las la-truck"');

/**
 * Text on the primary colour (buttons) and the primary colour on white
 * (links, prices): the same pair, checked against WCAG AA (4.5:1).
 */
export function primaryContrast(primary: string): number {
  return Math.round(contrastRatio('#ffffff', primary) * 100) / 100;
}
export const primaryReadable = (primary: string) =>
  contrastRatio('#ffffff', primary) >= MIN_TEXT_CONTRAST;

/**
 * `poppins` is the template's font, self-hosted, with Hind Siliguri for
 * Bangla letters; `system` is the phone's own fonts, with no download.
 */
export const FONTS = ['poppins', 'system'] as const;
export type ThemeFont = (typeof FONTS)[number];

/** Each font's CSS stack, the template's `--base-font-family` (storefront and admin preview). */
export const FONT_STACKS: Record<ThemeFont, string> = {
  poppins: "Poppins, 'Hind Siliguri', sans-serif",
  system:
    "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Bengali', 'Noto Sans', sans-serif",
};

/**
 * What a store edits of the theme's look, as in FleetCart: the primary
 * colour, the font, the logo and the favicon. The template's other colours,
 * corners and sizes are fixed (theme-replacement-plan D7).
 */
export const themeTokens = z
  .object({
    /** Checked against white when saved (WCAG AA, 4.5:1). */
    primary: color,
    font: z.enum(FONTS),
    logoMediaId: z.uuid().nullable(),
    faviconMediaId: z.uuid().nullable(),
  })
  .strict();
export type ThemeTokens = z.infer<typeof themeTokens>;

/** Short section IDs, so the editor can key and reorder sections. */
export const sectionId = z.string().regex(/^[a-z0-9]{4,16}$/);

/** A banner: an image (its text is in the image, as in FleetCart) and where it goes. */
const banner = z
  .object({
    mediaId: z.uuid().nullable(),
    link: themeLink.nullable(),
    /** Opens in a new tab. */
    newTab: z.boolean(),
  })
  .strict();
export type ThemeBanner = z.infer<typeof banner>;

/** Where a product tab's products come from (theme-replacement-plan D6). */
export const tabSource = z.discriminatedUnion('type', [
  z.object({ type: z.literal('newest') }).strict(),
  z.object({ type: z.literal('best_selling') }).strict(),
  z.object({ type: z.literal('on_sale') }).strict(),
  z.object({ type: z.literal('collection'), id: z.uuid() }).strict(),
  z.object({ type: z.literal('category'), id: z.uuid() }).strict(),
  /** From the shopper's browser storage; drawn by the browser. */
  z.object({ type: z.literal('recently_viewed') }).strict(),
]);
export type TabSource = z.infer<typeof tabSource>;

const productTab = z.object({ title: localized(40), source: tabSource }).strict();
export type ProductTab = z.infer<typeof productTab>;
export const MAX_TABS = 4;
/** Products per tab: two rows of seven, the template's product grid at desktop width. */
export const TAB_PRODUCTS = 14;

/** Banners per style: three full width over a background, two, three or one. */
export const BANNER_STYLES = {
  full_width_3: 3,
  columns_2: 2,
  columns_3: 3,
  columns_1: 1,
} as const;
export type BannerStyle = keyof typeof BANNER_STYLES;

export const themeSection = z.discriminatedUnion('type', [
  /** The slider, with up to two banners beside it. */
  z
    .object({
      type: z.literal('slider'),
      id: sectionId,
      slides: z
        .array(
          z
            .object({
              mediaId: z.uuid().nullable(),
              /**
               * The first caption line, large; `**word**` is bold, as the
               * template's `<b>`. Empty when the text is in the image.
               */
              caption1: localized(80),
              caption2: localized(160),
              link: themeLink.nullable(),
              /** Which side the captions sit on. */
              direction: z.enum(['left', 'right']),
            })
            .strict(),
        )
        .min(1)
        .max(5),
      banners: z.array(banner).max(2),
      /** Milliseconds a slide takes to change. */
      speed: z.int().min(200).max(3000),
      autoplay: z.boolean(),
      /** Milliseconds each slide shows when it plays by itself. */
      autoplaySpeed: z.int().min(1000).max(20000),
      dots: z.boolean(),
      arrows: z.boolean(),
    })
    .strict(),
  /** Short promises in a row, each an icon, a title and a line. */
  z
    .object({
      type: z.literal('features'),
      id: sectionId,
      items: z
        .array(z.object({ icon: lineIcon, title: localized(40), subtitle: localized(80) }).strict())
        .min(1)
        .max(5),
    })
    .strict(),
  /** Categories with a picture each, and a product tab per category. */
  z
    .object({
      type: z.literal('featured_categories'),
      id: sectionId,
      title: localized(80),
      subtitle: localized(160),
      /** Empty shows the first six top-level categories, without pictures. */
      categories: z.array(z.object({ id: z.uuid(), mediaId: z.uuid().nullable() }).strict()).max(6),
    })
    .strict(),
  z
    .object({
      type: z.literal('banners'),
      id: sectionId,
      style: z.enum(Object.keys(BANNER_STYLES) as [BannerStyle, ...BannerStyle[]]),
      /** Behind the full-width style only. */
      backgroundMediaId: z.uuid().nullable(),
      banners: z.array(banner).min(1).max(3),
    })
    .strict()
    .refine((s) => s.banners.length === BANNER_STYLES[s.style], {
      message: 'as many banners as the style shows',
      path: ['banners'],
    }),
  /** Product tabs: titles above one carousel, or a title with lists on the right. */
  z
    .object({
      type: z.literal('product_tabs'),
      id: sectionId,
      style: z.enum(['above', 'right']),
      /** Shown by the `right` style. */
      title: localized(80),
      tabs: z.array(productTab).min(1).max(MAX_TABS),
    })
    .strict(),
  /** Tabs over a grid of products. */
  z
    .object({
      type: z.literal('product_grid'),
      id: sectionId,
      tabs: z.array(productTab).min(1).max(MAX_TABS),
    })
    .strict(),
  /** Brand logos. Empty shows every brand with a logo, by name. */
  z
    .object({
      type: z.literal('top_brands'),
      id: sectionId,
      brandIds: z.array(z.uuid()).max(18),
    })
    .strict(),
]);
export type ThemeSection = z.infer<typeof themeSection>;
export type SectionType = ThemeSection['type'];
export const SECTION_TYPES = [
  'slider',
  'features',
  'featured_categories',
  'banners',
  'product_tabs',
  'product_grid',
  'top_brands',
] as const satisfies readonly SectionType[];

/** A primary menu link (the bar beside the category menu). */
const menuLink = z.object({ label: localized(40), link: themeLink }).strict();
export const MAX_MENU_LINKS = 8;

/** How a top-level category shows in the category (mega) menu. */
const menuCategory = z
  .object({
    id: z.uuid(),
    icon: lineIcon.nullable(),
    /** A picture behind the category's panel of subcategories. */
    panelMediaId: z.uuid().nullable(),
  })
  .strict();

export const SOCIAL_NETWORKS = [
  'facebook',
  'instagram',
  'youtube',
  'tiktok',
  'twitter',
  'linkedin',
  'pinterest',
] as const;

export const themeSchema = z
  .object({
    /** Bumped when the shape changes. 2 is the template theme (theme-replacement-plan D6). */
    version: z.literal(2),
    name: z.enum(THEME_NAMES),
    /** The preset the theme started from. */
    preset: z.enum(THEME_PRESETS),
    tokens: themeTokens,
    /** The top bar's line; holiday mode takes the slot during its dates. */
    announcement: z
      .object({ text: localized(140), link: themeLink.nullable() })
      .strict()
      .nullable(),
    menus: z
      .object({
        /** Empty shows the top-level categories in their order. */
        categories: z.array(menuCategory).max(12),
        primary: z.array(menuLink).max(MAX_MENU_LINKS),
      })
      .strict(),
    footer: z
      .object({
        /** A line under the logo. */
        tagline: localized(200),
        social: z
          .array(
            z
              .object({
                network: z.enum(SOCIAL_NETWORKS),
                url: z.url({ protocol: /^https$/ }).max(2048),
              })
              .strict(),
          )
          .max(SOCIAL_NETWORKS.length),
      })
      .strict(),
    sections: z
      .array(themeSection)
      .max(MAX_SECTIONS)
      .refine((list) => new Set(list.map((s) => s.id)).size === list.length, 'section IDs differ'),
    /** Settings of the fixed page templates. */
    pages: z
      .object({
        product: z
          .object({
            showRelated: z.boolean(),
            specifications: z.enum(['table', 'list']),
            /** The banner in the product page's sidebar. */
            banner: banner.nullable(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();
export type Theme = z.infer<typeof themeSchema>;

/** Every media ID a theme refers to: logo, favicon, menus, sections and banners. */
export function themeMediaIds(theme: Theme): string[] {
  const ids: (string | null)[] = [theme.tokens.logoMediaId, theme.tokens.faviconMediaId];
  ids.push(...theme.menus.categories.map((c) => c.panelMediaId));
  ids.push(theme.pages.product.banner?.mediaId ?? null);
  for (const s of theme.sections) {
    if (s.type === 'slider') {
      ids.push(...s.slides.map((slide) => slide.mediaId), ...s.banners.map((b) => b.mediaId));
    }
    if (s.type === 'banners') ids.push(s.backgroundMediaId, ...s.banners.map((b) => b.mediaId));
    if (s.type === 'featured_categories') ids.push(...s.categories.map((c) => c.mediaId));
  }
  return [...new Set(ids.filter((id): id is string => id !== null))];
}

/** Every store record a theme links to, by kind, for the page API to resolve. */
export function themeLinkTargets(
  theme: Theme,
): Record<'category' | 'collection' | 'product' | 'page', string[]> {
  const out = {
    category: new Set<string>(),
    collection: new Set<string>(),
    product: new Set<string>(),
    page: new Set<string>(),
  };
  const add = (link: ThemeLink | null | undefined) => {
    if (link && link.type !== 'url' && link.type !== 'search') out[link.type].add(link.id);
  };
  const tabs = (list: ProductTab[]) => {
    for (const t of list) {
      if (t.source.type === 'collection') out.collection.add(t.source.id);
      if (t.source.type === 'category') out.category.add(t.source.id);
    }
  };
  add(theme.announcement?.link);
  for (const m of theme.menus.primary) add(m.link);
  for (const c of theme.menus.categories) out.category.add(c.id);
  add(theme.pages.product.banner?.link);
  for (const s of theme.sections) {
    if (s.type === 'slider') {
      for (const slide of s.slides) add(slide.link);
      for (const b of s.banners) add(b.link);
    }
    if (s.type === 'banners') for (const b of s.banners) add(b.link);
    if (s.type === 'featured_categories') for (const c of s.categories) out.category.add(c.id);
    if (s.type === 'product_tabs' || s.type === 'product_grid') tabs(s.tabs);
  }
  return {
    category: [...out.category],
    collection: [...out.collection],
    product: [...out.product],
    page: [...out.page],
  };
}
