// One homepage section's settings (phase-3-plan §3.4, theme-replacement-plan
// D6): the template's section types, with texts in both languages, images,
// links, and where each product tab's products come from.
import {
  BANNER_STYLES,
  type BannerStyle,
  MAX_TABS,
  type ProductTab,
  type TabSource,
  type ThemeBanner,
  type ThemeSection,
} from '@managemind/shared/storefront';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useLocale } from '../../i18n';
import {
  attributesQuery,
  categoriesQuery,
  categoryOptions,
  collectionsQuery,
  pick,
} from '../../lib/catalog';
import type { Lang } from '../catalog/language-tabs';
import { fieldLabel } from '../field-styles';
import { Button } from '../ui/button';
import { chipClass } from '../ui/segmented';
import { Select } from '../ui/select';
import { SwitchRow } from '../ui/switch';
import { ImagePicker } from './image-picker';
import { LinkPicker } from './link-picker';
import { LocalizedField } from './localized-field';
import { IconInput } from './menus-editor';

const emptyBanner = (): ThemeBanner => ({ mediaId: null, link: null, newTab: false });

/** A short random section ID. */
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('');

/** A new section of a kind, with empty texts (the storefront hides empty ones). */
export function newSection(type: ThemeSection['type']): ThemeSection {
  const id = newId();
  switch (type) {
    case 'slider':
      return {
        type,
        id,
        slides: [{ mediaId: null, caption1: {}, caption2: {}, link: null, direction: 'left' }],
        banners: [],
        speed: 1000,
        autoplay: false,
        autoplaySpeed: 5000,
        dots: true,
        arrows: true,
      };
    case 'features':
      return { type, id, items: [{ icon: 'las la-truck', title: {}, subtitle: {} }] };
    case 'featured_categories':
      return { type, id, title: {}, subtitle: {}, categories: [] };
    case 'banners':
      return {
        type,
        id,
        style: 'columns_2',
        backgroundMediaId: null,
        banners: [emptyBanner(), emptyBanner()],
      };
    case 'product_tabs':
      return {
        type,
        id,
        style: 'above',
        title: {},
        tabs: [{ title: {}, source: { type: 'newest' } }],
      };
    case 'product_grid':
      return { type, id, tabs: [{ title: {}, source: { type: 'newest' } }] };
    case 'top_brands':
      return { type, id, brandIds: [] };
  }
}

function Choice<V extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  chips,
}: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
  disabled?: boolean | undefined;
  /** A few short choices, as chips (.mm-chipq). */
  chips?: boolean;
}) {
  const id = useId();
  if (chips)
    return (
      <div className="flex flex-col">
        <span id={id} className={fieldLabel}>
          {label}
        </span>
        <fieldset
          aria-labelledby={id}
          disabled={disabled}
          className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={o.value === value}
              onClick={() => onChange(o.value)}
              className={chipClass}
            >
              {o.label}
            </button>
          ))}
        </fieldset>
      </div>
    );
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <Select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(next) => onChange(next as V)}
        options={options}
      />
    </div>
  );
}

function CheckList({
  legend,
  hint,
  options,
  selected,
  onChange,
  max,
  disabled,
}: {
  legend: string;
  hint: string;
  options: { id: string; label: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  max: number;
  disabled?: boolean | undefined;
}) {
  return (
    <fieldset
      className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3"
      disabled={disabled}
    >
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      <p className="text-sm text-muted-foreground">{hint}</p>
      {options.map((o) => (
        <label key={o.id} className="flex min-h-10 items-center gap-3 md:min-h-9">
          <input
            type="checkbox"
            checked={selected.includes(o.id)}
            disabled={!selected.includes(o.id) && selected.length >= max}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...selected, o.id].slice(0, max)
                  : selected.filter((x) => x !== o.id),
              )
            }
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

/** A box for one item of a list (a slide, a banner, a tab), with its remove button. */
function Item({
  legend,
  removeLabel,
  onRemove,
  disabled,
  children,
}: {
  legend: string;
  removeLabel?: string;
  onRemove?: (() => void) | undefined;
  disabled?: boolean | undefined;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <legend className="px-1 font-medium">{legend}</legend>
      {children}
      {onRemove && removeLabel && (
        <div>
          <Button variant="ghost" disabled={disabled} onClick={onRemove}>
            {removeLabel}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

function AddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean | undefined;
}) {
  return (
    <div>
      <Button variant="secondary" disabled={disabled} onClick={onClick}>
        {label}
      </Button>
    </div>
  );
}

function BannerFields({
  value,
  onChange,
  disabled,
}: {
  value: ThemeBanner;
  onChange: (banner: ThemeBanner) => void;
  disabled?: boolean | undefined;
}) {
  const { t } = useLocale();
  return (
    <>
      <ImagePicker
        banner
        label={t('section.image')}
        mediaId={value.mediaId}
        disabled={disabled}
        onChange={(mediaId) => onChange({ ...value, mediaId })}
      />
      <LinkPicker
        value={value.link}
        disabled={disabled}
        onChange={(link) => onChange({ ...value, link })}
      />
      {value.link && (
        <SwitchRow
          label={t('section.newTab')}
          checked={value.newTab}
          disabled={disabled}
          onCheckedChange={(newTab) => onChange({ ...value, newTab })}
        />
      )}
    </>
  );
}

const SOURCES: TabSource['type'][] = [
  'newest',
  'best_selling',
  'on_sale',
  'category',
  'collection',
  'recently_viewed',
];

/** Product tabs: each a title and where its products come from. */
function TabsFields({
  tabs,
  onChange,
  defaultLang,
  disabled,
}: {
  tabs: ProductTab[];
  onChange: (tabs: ProductTab[]) => void;
  defaultLang: Lang;
  disabled?: boolean | undefined;
}) {
  const { t, locale } = useLocale();
  const categories = useQuery(categoriesQuery);
  const collections = useQuery(collectionsQuery);
  const common = { defaultLang, disabled: Boolean(disabled), stacked: true };
  const categoryList = categoryOptions(categories.data ?? [], locale);
  const collectionList = (collections.data ?? []).map((c) => ({
    id: c.id,
    label: pick(c.translations, locale)?.name ?? '—',
  }));
  const sourceOf = (type: TabSource['type'], current: TabSource): TabSource | null => {
    if (type === 'category') {
      const id = current.type === 'category' ? current.id : categoryList[0]?.id;
      return id ? { type, id } : null;
    }
    if (type === 'collection') {
      const id = current.type === 'collection' ? current.id : collectionList[0]?.id;
      return id ? { type, id } : null;
    }
    return { type };
  };
  return (
    <div className="flex flex-col gap-3">
      {tabs.map((tab, i) => {
        const setTab = (next: ProductTab) => onChange(tabs.map((x, j) => (j === i ? next : x)));
        const { source } = tab;
        return (
          <Item
            key={i}
            legend={t('section.tab', { n: i + 1 })}
            removeLabel={t('section.removeTab', { n: i + 1 })}
            onRemove={tabs.length > 1 ? () => onChange(tabs.filter((_, j) => j !== i)) : undefined}
            disabled={disabled}
          >
            <LocalizedField
              {...common}
              label="section.tabTitle"
              maxLength={40}
              value={tab.title}
              onChange={(title) => setTab({ ...tab, title })}
            />
            <Choice
              label={t('section.source')}
              value={source.type}
              disabled={disabled}
              options={SOURCES.map((s) => ({ value: s, label: t(`section.source.${s}`) }))}
              onChange={(type) => {
                const next = sourceOf(type, source);
                if (next) setTab({ ...tab, source: next });
              }}
            />
            {source.type === 'category' && (
              <Choice
                label={t('section.source.category')}
                value={source.id}
                disabled={disabled}
                options={categoryList.map((c) => ({ value: c.id, label: c.label }))}
                onChange={(id) => setTab({ ...tab, source: { type: 'category', id } })}
              />
            )}
            {source.type === 'collection' && (
              <Choice
                label={t('section.source.collection')}
                value={source.id}
                disabled={disabled}
                options={collectionList.map((c) => ({ value: c.id, label: c.label }))}
                onChange={(id) => setTab({ ...tab, source: { type: 'collection', id } })}
              />
            )}
          </Item>
        );
      })}
      {tabs.length < MAX_TABS && (
        <AddButton
          label={t('section.addTab')}
          disabled={disabled}
          onClick={() => onChange([...tabs, { title: {}, source: { type: 'newest' } }])}
        />
      )}
    </div>
  );
}

export function SectionEditor({
  section,
  onChange,
  defaultLang,
  disabled,
}: {
  section: ThemeSection;
  onChange: (section: ThemeSection) => void;
  defaultLang: Lang;
  disabled?: boolean | undefined;
}) {
  const { t, locale } = useLocale();
  const categories = useQuery({
    ...categoriesQuery,
    enabled: section.type === 'featured_categories',
  });
  const attributes = useQuery({ ...attributesQuery, enabled: section.type === 'top_brands' });
  const common = { defaultLang, disabled: Boolean(disabled), stacked: true };

  switch (section.type) {
    case 'slider': {
      const set = (next: Partial<typeof section>) => onChange({ ...section, ...next });
      return (
        <div className="flex flex-col gap-4">
          {section.slides.map((slide, i) => {
            const setSlide = (next: typeof slide) =>
              set({ slides: section.slides.map((s, j) => (j === i ? next : s)) });
            return (
              <Item
                key={i}
                legend={t('section.slide', { n: i + 1 })}
                removeLabel={t('section.removeSlide', { n: i + 1 })}
                onRemove={
                  section.slides.length > 1
                    ? () => set({ slides: section.slides.filter((_, j) => j !== i) })
                    : undefined
                }
                disabled={disabled}
              >
                <ImagePicker
                  banner
                  label={t('section.image')}
                  mediaId={slide.mediaId}
                  disabled={disabled}
                  onChange={(mediaId) => setSlide({ ...slide, mediaId })}
                />
                <LocalizedField
                  {...common}
                  label="section.caption1"
                  maxLength={80}
                  value={slide.caption1}
                  onChange={(caption1) => setSlide({ ...slide, caption1 })}
                />
                <p className="-mt-2 text-[13px] text-muted-foreground">
                  {t('section.caption1Hint')}
                </p>
                <LocalizedField
                  {...common}
                  label="section.caption2"
                  maxLength={160}
                  value={slide.caption2}
                  onChange={(caption2) => setSlide({ ...slide, caption2 })}
                />
                <Choice
                  chips
                  label={t('section.direction')}
                  value={slide.direction}
                  disabled={disabled}
                  options={[
                    { value: 'left', label: t('section.direction.left') },
                    { value: 'right', label: t('section.direction.right') },
                  ]}
                  onChange={(direction) => setSlide({ ...slide, direction })}
                />
                <LinkPicker
                  value={slide.link}
                  disabled={disabled}
                  onChange={(link) => setSlide({ ...slide, link })}
                />
              </Item>
            );
          })}
          {section.slides.length < 5 && (
            <AddButton
              label={t('section.addSlide')}
              disabled={disabled}
              onClick={() =>
                set({
                  slides: [
                    ...section.slides,
                    { mediaId: null, caption1: {}, caption2: {}, link: null, direction: 'left' },
                  ],
                })
              }
            />
          )}
          <div>
            <p className="font-medium">{t('section.sliderBanners')}</p>
            <p className="text-sm text-muted-foreground">{t('section.sliderBannersHint')}</p>
          </div>
          {section.banners.map((b, i) => (
            <Item
              key={i}
              legend={t('section.banner', { n: i + 1 })}
              removeLabel={t('section.removeBanner', { n: i + 1 })}
              onRemove={() => set({ banners: section.banners.filter((_, j) => j !== i) })}
              disabled={disabled}
            >
              <BannerFields
                value={b}
                disabled={disabled}
                onChange={(next) =>
                  set({ banners: section.banners.map((x, j) => (j === i ? next : x)) })
                }
              />
            </Item>
          ))}
          {section.banners.length < 2 && (
            <AddButton
              label={t('section.addBanner')}
              disabled={disabled}
              onClick={() => set({ banners: [...section.banners, emptyBanner()] })}
            />
          )}
          <SwitchRow
            label={t('section.autoplay')}
            checked={section.autoplay}
            disabled={disabled}
            onCheckedChange={(autoplay) => set({ autoplay })}
          />
          {section.autoplay && (
            <Choice
              chips
              label={t('section.autoplaySpeed')}
              value={String(section.autoplaySpeed)}
              disabled={disabled}
              options={[3000, 5000, 8000].map((ms) => ({
                value: String(ms),
                label: t('section.seconds', { n: ms / 1000 }),
              }))}
              onChange={(ms) => set({ autoplaySpeed: Number(ms) })}
            />
          )}
          <SwitchRow
            label={t('section.arrows')}
            checked={section.arrows}
            disabled={disabled}
            onCheckedChange={(arrows) => set({ arrows })}
          />
          <SwitchRow
            label={t('section.dots')}
            checked={section.dots}
            disabled={disabled}
            onCheckedChange={(dots) => set({ dots })}
          />
        </div>
      );
    }
    case 'features':
      return (
        <div className="flex flex-col gap-4">
          {section.items.map((item, i) => {
            const setItem = (next: typeof item) =>
              onChange({ ...section, items: section.items.map((x, j) => (j === i ? next : x)) });
            return (
              <Item
                key={i}
                legend={t('section.feature', { n: i + 1 })}
                removeLabel={t('section.removeFeature', { n: i + 1 })}
                onRemove={
                  section.items.length > 1
                    ? () => onChange({ ...section, items: section.items.filter((_, j) => j !== i) })
                    : undefined
                }
                disabled={disabled}
              >
                <IconInput
                  value={item.icon}
                  disabled={disabled}
                  onChange={(icon) => setItem({ ...item, icon })}
                />
                <LocalizedField
                  {...common}
                  label="section.featureTitle"
                  maxLength={40}
                  value={item.title}
                  onChange={(title) => setItem({ ...item, title })}
                />
                <LocalizedField
                  {...common}
                  label="section.featureSubtitle"
                  maxLength={80}
                  value={item.subtitle}
                  onChange={(subtitle) => setItem({ ...item, subtitle })}
                />
              </Item>
            );
          })}
          {section.items.length < 5 && (
            <AddButton
              label={t('section.addFeature')}
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...section,
                  items: [...section.items, { icon: 'las la-truck', title: {}, subtitle: {} }],
                })
              }
            />
          )}
        </div>
      );
    case 'featured_categories': {
      const options = categoryOptions(categories.data ?? [], locale);
      const label = (id: string) => options.find((o) => o.id === id)?.label ?? '—';
      return (
        <div className="flex flex-col gap-4">
          <LocalizedField
            {...common}
            label="section.title"
            maxLength={80}
            value={section.title}
            onChange={(title) => onChange({ ...section, title })}
          />
          <LocalizedField
            {...common}
            label="section.subtitle"
            maxLength={160}
            value={section.subtitle}
            onChange={(subtitle) => onChange({ ...section, subtitle })}
          />
          <CheckList
            legend={t('section.categories')}
            hint={t('section.featuredCategoriesHint')}
            options={options}
            max={6}
            selected={section.categories.map((c) => c.id)}
            disabled={disabled}
            onChange={(ids) =>
              onChange({
                ...section,
                categories: ids.map(
                  (id) => section.categories.find((c) => c.id === id) ?? { id, mediaId: null },
                ),
              })
            }
          />
          {section.categories.map((c, i) => (
            <ImagePicker
              key={c.id}
              label={t('section.categoryPicture', { category: label(c.id) })}
              mediaId={c.mediaId}
              disabled={disabled}
              onChange={(mediaId) =>
                onChange({
                  ...section,
                  categories: section.categories.map((x, j) => (j === i ? { ...x, mediaId } : x)),
                })
              }
            />
          ))}
        </div>
      );
    }
    case 'banners': {
      const count = BANNER_STYLES[section.style];
      return (
        <div className="flex flex-col gap-4">
          <Choice
            label={t('section.bannerStyle')}
            value={section.style}
            disabled={disabled}
            options={(Object.keys(BANNER_STYLES) as BannerStyle[]).map((s) => ({
              value: s,
              label: t(`section.bannerStyle.${s}`),
            }))}
            onChange={(style) =>
              onChange({
                ...section,
                style,
                banners: Array.from(
                  { length: BANNER_STYLES[style] },
                  (_, i) => section.banners[i] ?? emptyBanner(),
                ),
              })
            }
          />
          {section.style === 'full_width_3' && (
            <ImagePicker
              banner
              label={t('section.background')}
              mediaId={section.backgroundMediaId}
              disabled={disabled}
              onChange={(backgroundMediaId) => onChange({ ...section, backgroundMediaId })}
            />
          )}
          {section.banners.slice(0, count).map((b, i) => (
            <Item key={i} legend={t('section.banner', { n: i + 1 })}>
              <BannerFields
                value={b}
                disabled={disabled}
                onChange={(next) =>
                  onChange({
                    ...section,
                    banners: section.banners.map((x, j) => (j === i ? next : x)),
                  })
                }
              />
            </Item>
          ))}
        </div>
      );
    }
    case 'product_tabs':
      return (
        <div className="flex flex-col gap-4">
          <Choice
            chips
            label={t('section.tabsStyle')}
            value={section.style}
            disabled={disabled}
            options={[
              { value: 'above', label: t('section.tabsStyle.above') },
              { value: 'right', label: t('section.tabsStyle.right') },
            ]}
            onChange={(style) => onChange({ ...section, style })}
          />
          {section.style === 'right' && (
            <LocalizedField
              {...common}
              label="section.title"
              maxLength={80}
              value={section.title}
              onChange={(title) => onChange({ ...section, title })}
            />
          )}
          <TabsFields
            tabs={section.tabs}
            defaultLang={defaultLang}
            disabled={disabled}
            onChange={(tabs) => onChange({ ...section, tabs })}
          />
        </div>
      );
    case 'product_grid':
      return (
        <TabsFields
          tabs={section.tabs}
          defaultLang={defaultLang}
          disabled={disabled}
          onChange={(tabs) => onChange({ ...section, tabs })}
        />
      );
    case 'top_brands': {
      const brand = attributes.data?.find((a) => a.key === 'brand');
      return (
        <CheckList
          legend={t('section.brands')}
          hint={t('section.brandsHint')}
          max={18}
          options={(brand?.values ?? []).map((v) => ({
            id: v.id,
            label: pick(v.label, locale) ?? '—',
          }))}
          selected={section.brandIds}
          disabled={disabled}
          onChange={(brandIds) => onChange({ ...section, brandIds })}
        />
      );
    }
  }
}
