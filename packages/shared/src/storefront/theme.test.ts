import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';
import { defaultTheme, presetTheme } from './presets';
import {
  primaryContrast,
  primaryReadable,
  THEME_PRESETS,
  type Theme,
  themeLinkTargets,
  themeMediaIds,
  themeSchema,
} from './theme';

const id = (n: number) => `0192f0c3-1111-7222-8333-${String(n).padStart(12, '0')}`;

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('checks white on the primary colour', () => {
    expect(primaryContrast('#0068e1')).toBeGreaterThanOrEqual(4.5);
    expect(primaryReadable('#0068e1')).toBe(true);
    expect(primaryReadable('#66aaff')).toBe(false);
  });
});

describe.each(THEME_PRESETS)('preset %s', (preset) => {
  const theme = presetTheme(preset);

  it('parses as a theme, unchanged', () => {
    expect(themeSchema.parse(theme)).toEqual(theme);
  });

  it('gives a fresh copy each time', () => {
    const copy = presetTheme(preset);
    copy.sections.pop();
    expect(presetTheme(preset).sections).toHaveLength(theme.sections.length);
  });
});

describe('themeSchema', () => {
  const theme = defaultTheme();

  it('lowercases the colour and refuses a bad one', () => {
    const parsed = themeSchema.parse({ ...theme, tokens: { ...theme.tokens, primary: '#0068E1' } });
    expect(parsed.tokens.primary).toBe('#0068e1');
    expect(
      themeSchema.safeParse({ ...theme, tokens: { ...theme.tokens, primary: 'blue' } }).success,
    ).toBe(false);
  });

  it('refuses version 1 and unknown sections', () => {
    expect(themeSchema.safeParse({ ...theme, version: 1 }).success).toBe(false);
    const hero = { type: 'hero', id: 'hero1', size: 'large', slides: [] };
    expect(themeSchema.safeParse({ ...theme, sections: [hero] }).success).toBe(false);
  });

  it('wants as many banners as the style shows', () => {
    const b = { mediaId: null, link: null, newTab: false };
    const ok = {
      type: 'banners',
      id: 'ban1',
      style: 'columns_2',
      backgroundMediaId: null,
      banners: [b, b],
    };
    expect(themeSchema.safeParse({ ...theme, sections: [ok] }).success).toBe(true);
    const short = { ...ok, banners: [b] };
    expect(themeSchema.safeParse({ ...theme, sections: [short] }).success).toBe(false);
  });

  it('takes line-awesome icons only', () => {
    const features = (icon: string) => ({
      ...theme,
      sections: [
        { type: 'features', id: 'fea1', items: [{ icon, title: { en: 'A' }, subtitle: {} }] },
      ],
    });
    expect(themeSchema.safeParse(features('las la-truck')).success).toBe(true);
    expect(themeSchema.safeParse(features('<script>')).success).toBe(false);
  });

  it('refuses repeated section IDs and more than 16 sections', () => {
    const s = theme.sections[1];
    expect(themeSchema.safeParse({ ...theme, sections: [s, s] }).success).toBe(false);
    const many = Array.from({ length: 17 }, (_, i) => ({ ...s, id: `sec${i}x` }));
    expect(themeSchema.safeParse({ ...theme, sections: many }).success).toBe(false);
  });
});

describe('what a theme refers to', () => {
  const theme: Theme = {
    ...defaultTheme(),
    tokens: { ...defaultTheme().tokens, logoMediaId: id(1) },
    menus: {
      categories: [{ id: id(20), icon: 'las la-tv', panelMediaId: id(2) }],
      primary: [{ label: { en: 'Sale' }, link: { type: 'collection', id: id(21) } }],
    },
    sections: [
      {
        type: 'slider',
        id: 'sli1',
        slides: [
          {
            mediaId: id(3),
            caption1: {},
            caption2: {},
            link: { type: 'product', id: id(22) },
            direction: 'left',
          },
        ],
        banners: [{ mediaId: id(4), link: { type: 'page', id: id(23) }, newTab: false }],
        speed: 1000,
        autoplay: true,
        autoplaySpeed: 5000,
        dots: true,
        arrows: true,
      },
      {
        type: 'featured_categories',
        id: 'fca1',
        title: {},
        subtitle: {},
        categories: [{ id: id(24), mediaId: id(5) }],
      },
      {
        type: 'product_grid',
        id: 'gri1',
        tabs: [
          { title: {}, source: { type: 'category', id: id(25) } },
          { title: {}, source: { type: 'collection', id: id(26) } },
          { title: {}, source: { type: 'newest' } },
        ],
      },
    ],
  };

  it('lists its images once each', () => {
    expect(themeMediaIds(theme).sort()).toEqual([id(1), id(2), id(3), id(4), id(5)].sort());
  });

  it('lists the records it links to', () => {
    const t = themeLinkTargets(theme);
    expect(t.category.sort()).toEqual([id(20), id(24), id(25)].sort());
    expect(t.collection.sort()).toEqual([id(21), id(26)].sort());
    expect(t.product).toEqual([id(22)]);
    expect(t.page).toEqual([id(23)]);
  });
});
