// Theme presets (phase-3-plan §3.4, theme-replacement-plan D6): the starting
// settings of the one `classic` theme. `general` is the template's home
// page, top to bottom, with the template's tokens. A preset holds no store's
// records or images: banners and slides wait for the store's own pictures,
// and the category sections show its top-level categories until it picks.
// Choosing a preset replaces the draft; staff can then change anything.
import type { Theme, ThemePreset } from './theme';

const PRESETS: Record<ThemePreset, () => Theme> = {
  general: () => ({
    version: 2,
    name: 'classic',
    preset: 'general',
    tokens: { primary: '#0068e1', font: 'poppins', logoMediaId: null, faviconMediaId: null },
    announcement: null,
    menus: { categories: [], primary: [] },
    footer: { tagline: {}, social: [] },
    sections: [
      {
        type: 'slider',
        id: 'slider1',
        slides: [
          {
            mediaId: null,
            caption1: { bn: '**নতুন** কালেকশন', en: '**NEW** COLLECTION' },
            caption2: {
              bn: 'এই মৌসুমের সেরা পণ্য, সবচেয়ে ভালো দামে',
              en: 'The best of the season, at the best prices',
            },
            link: null,
            direction: 'left',
          },
          {
            mediaId: null,
            caption1: { bn: '**সেরা** অফার', en: '**BEST** DEALS' },
            caption2: {
              bn: 'প্রতিদিনের পণ্যে বিশেষ ছাড়',
              en: 'Special prices on everyday favourites',
            },
            link: null,
            direction: 'right',
          },
        ],
        banners: [
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
        ],
        speed: 1000,
        autoplay: false,
        autoplaySpeed: 5000,
        dots: true,
        arrows: true,
      },
      {
        type: 'features',
        id: 'features1',
        items: [
          {
            icon: 'las la-headphones',
            title: { bn: 'সবসময় সাহায্য', en: 'ALWAYS HERE' },
            subtitle: { bn: 'যেকোনো প্রশ্নে আমাদের জানান', en: 'Ask us anything' },
          },
          {
            icon: 'las la-money-bill-wave',
            title: { bn: 'ক্যাশ অন ডেলিভারি', en: 'CASH ON DELIVERY' },
            subtitle: { bn: 'পণ্য হাতে পেয়ে টাকা দিন', en: 'Pay when it arrives' },
          },
          {
            icon: 'las la-shield-alt',
            title: { bn: 'নিরাপদ পেমেন্ট', en: 'SECURE PAYMENT' },
            subtitle: { bn: 'কার্ড, বিকাশ, নগদ', en: 'Cards, bKash, Nagad' },
          },
          {
            icon: 'las la-truck',
            title: { bn: 'সারা দেশে ডেলিভারি', en: 'NATIONWIDE DELIVERY' },
            subtitle: { bn: 'ঢাকায় ১–২ দিনে', en: '1–2 days in Dhaka' },
          },
          {
            icon: 'las la-calendar-minus',
            title: { bn: '৭ দিনে রিটার্ন', en: '7 DAYS RETURN' },
            subtitle: { bn: 'সহজে ফেরত দিন', en: 'Easy returns' },
          },
        ],
      },
      {
        type: 'featured_categories',
        id: 'featcats1',
        title: { bn: 'জনপ্রিয় ক্যাটাগরি', en: 'Top Categories in Sales and Trending' },
        subtitle: {
          bn: 'আপনার পছন্দের ক্যাটাগরি থেকে বেছে নিন আর সাশ্রয় করুন।',
          en: 'Choose a product from your favourite category and save money.',
        },
        categories: [],
      },
      {
        type: 'banners',
        id: 'banners1',
        style: 'full_width_3',
        backgroundMediaId: null,
        banners: [
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
        ],
      },
      {
        type: 'product_tabs',
        id: 'tabs1',
        style: 'above',
        title: {},
        tabs: [
          { title: { bn: 'নতুন', en: 'New Arrival' }, source: { type: 'newest' } },
          { title: { bn: 'সবচেয়ে বিক্রিত', en: 'Best Selling' }, source: { type: 'best_selling' } },
          { title: { bn: 'ছাড়ে', en: 'On Sale' }, source: { type: 'on_sale' } },
        ],
      },
      { type: 'top_brands', id: 'brands1', brandIds: [] },
      {
        type: 'banners',
        id: 'banners2',
        style: 'columns_2',
        backgroundMediaId: null,
        banners: [
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
        ],
      },
      {
        type: 'product_grid',
        id: 'grid1',
        tabs: [
          { title: { bn: 'নতুন পণ্য', en: 'Latest' }, source: { type: 'newest' } },
          { title: { bn: 'ছাড়ে', en: 'On Sale' }, source: { type: 'on_sale' } },
        ],
      },
      {
        type: 'banners',
        id: 'banners3',
        style: 'columns_3',
        backgroundMediaId: null,
        banners: [
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
          { mediaId: null, link: null, newTab: false },
        ],
      },
      {
        type: 'product_tabs',
        id: 'tabs2',
        style: 'right',
        title: { bn: 'সেরা বিক্রিত', en: 'Hot Best Sellers' },
        tabs: [
          { title: { bn: 'নতুন পণ্য', en: 'Latest Products' }, source: { type: 'newest' } },
          {
            title: { bn: 'সম্প্রতি দেখা', en: 'Recently Viewed' },
            source: { type: 'recently_viewed' },
          },
          { title: { bn: 'ছাড়ে', en: 'On Sale' }, source: { type: 'on_sale' } },
          { title: { bn: 'সবচেয়ে বিক্রিত', en: 'Top Selling' }, source: { type: 'best_selling' } },
        ],
      },
      {
        type: 'banners',
        id: 'banners4',
        style: 'columns_1',
        backgroundMediaId: null,
        banners: [{ mediaId: null, link: null, newTab: false }],
      },
    ],
    pages: { product: { showRelated: true, specifications: 'table', banner: null } },
  }),
};

export const presetTheme = (preset: ThemePreset): Theme => PRESETS[preset]();

/** The theme a store shows before its first publish. */
export const defaultTheme = (): Theme => presetTheme('general');
