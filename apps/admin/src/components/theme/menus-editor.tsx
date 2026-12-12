// The theme's menus and footer links (theme-replacement-plan D6): which
// top-level categories the category menu shows, with an icon and a panel
// picture each; the primary menu's links; the footer's social links.
import { MAX_MENU_LINKS, SOCIAL_NETWORKS, type Theme } from '@managemind/shared/storefront';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useLocale } from '../../i18n';
import { categoriesQuery, categoryOptions } from '../../lib/catalog';
import type { Lang } from '../catalog/language-tabs';
import { fieldLabel } from '../field-styles';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { ImagePicker } from './image-picker';
import { LinkPicker } from './link-picker';
import { LocalizedField } from './localized-field';

type Menus = Theme['menus'];
type Social = Theme['footer']['social'];

const MAX_MENU_CATEGORIES = 12;

export function MenusFields({
  menus,
  onChange,
  defaultLang,
  disabled,
}: {
  menus: Menus;
  onChange: (menus: Menus) => void;
  defaultLang: Lang;
  disabled: boolean;
}) {
  const { t, locale } = useLocale();
  const categories = useQuery(categoriesQuery);
  const topLevel = categoryOptions(categories.data ?? [], locale).filter((c) => c.depth === 0);
  const chosen = menus.categories;
  const label = (id: string) => topLevel.find((c) => c.id === id)?.label ?? '—';
  const setCategory = (i: number, next: Menus['categories'][number]) =>
    onChange({ ...menus, categories: chosen.map((c, j) => (j === i ? next : c)) });

  return (
    <>
      <fieldset
        disabled={disabled}
        className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3"
      >
        <legend className="px-1 text-sm font-medium">{t('theme.menuCategories')}</legend>
        <p className="text-sm text-muted-foreground">{t('theme.menuCategoriesHint')}</p>
        {topLevel.map((c) => {
          const on = chosen.some((x) => x.id === c.id);
          return (
            <label key={c.id} className="flex min-h-10 items-center gap-3 md:min-h-9">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && chosen.length >= MAX_MENU_CATEGORIES}
                onChange={(e) =>
                  onChange({
                    ...menus,
                    categories: e.target.checked
                      ? [...chosen, { id: c.id, icon: null, panelMediaId: null }]
                      : chosen.filter((x) => x.id !== c.id),
                  })
                }
              />
              {c.label}
            </label>
          );
        })}
      </fieldset>
      {chosen.map((c, i) => (
        <fieldset
          key={c.id}
          className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3"
        >
          <legend className="px-1 font-medium">{label(c.id)}</legend>
          <IconInput
            value={c.icon ?? ''}
            disabled={disabled}
            onChange={(icon) => setCategory(i, { ...c, icon: icon.trim() || null })}
          />
          <ImagePicker
            label={t('theme.menuPanelPicture')}
            mediaId={c.panelMediaId}
            disabled={disabled}
            onChange={(panelMediaId) => setCategory(i, { ...c, panelMediaId })}
          />
        </fieldset>
      ))}
      <div>
        <p className="font-medium">{t('theme.menuPrimary')}</p>
        <p className="text-sm text-muted-foreground">{t('theme.menuPrimaryHint')}</p>
      </div>
      {menus.primary.map((item, i) => (
        <fieldset
          key={i}
          className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3"
        >
          <legend className="px-1 font-medium">{t('theme.menuLink', { n: i + 1 })}</legend>
          <LocalizedField
            label="theme.menuLinkLabel"
            stacked
            defaultLang={defaultLang}
            maxLength={40}
            disabled={disabled}
            value={item.label}
            onChange={(next) =>
              onChange({
                ...menus,
                primary: menus.primary.map((x, j) => (j === i ? { ...x, label: next } : x)),
              })
            }
          />
          <LinkPicker
            value={item.link}
            disabled={disabled}
            onChange={(link) =>
              link &&
              onChange({
                ...menus,
                primary: menus.primary.map((x, j) => (j === i ? { ...x, link } : x)),
              })
            }
          />
          <div>
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={() =>
                onChange({ ...menus, primary: menus.primary.filter((_, j) => j !== i) })
              }
            >
              {t('theme.removeMenuLink', { n: i + 1 })}
            </Button>
          </div>
        </fieldset>
      ))}
      {menus.primary.length < MAX_MENU_LINKS && (
        <div>
          <Button
            variant="secondary"
            disabled={disabled || !topLevel[0]}
            onClick={() =>
              topLevel[0] &&
              onChange({
                ...menus,
                // A link needs a target; it starts at the first category.
                primary: [
                  ...menus.primary,
                  { label: {}, link: { type: 'category', id: topLevel[0].id } },
                ],
              })
            }
          >
            {t('theme.addMenuLink')}
          </Button>
        </div>
      )}
    </>
  );
}

export function SocialFields({
  social,
  onChange,
  disabled,
}: {
  social: Social;
  onChange: (social: Social) => void;
  disabled: boolean;
}) {
  const { t } = useLocale();
  const id = useId();
  const urlOf = (network: Social[number]['network']) =>
    social.find((s) => s.network === network)?.url ?? '';
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2.5">
      <legend className={fieldLabel}>{t('theme.social')}</legend>
      {SOCIAL_NETWORKS.map((network) => (
        <div key={network} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2.5">
          <label htmlFor={`${id}-${network}`} className="text-[13px]">
            {t(`theme.social.${network}`)}
          </label>
          <Input
            id={`${id}-${network}`}
            type="url"
            inputMode="url"
            placeholder="https://"
            defaultValue={urlOf(network)}
            onBlur={(e) => {
              const url = e.target.value.trim();
              const rest = social.filter((s) => s.network !== network);
              const valid = /^https:\/\/\S+$/.test(url);
              onChange(
                SOCIAL_NETWORKS.flatMap((n) => {
                  if (n === network) return valid ? [{ network, url }] : [];
                  return rest.filter((s) => s.network === n);
                }),
              );
            }}
          />
        </div>
      ))}
      <p className="text-[13px] text-muted-foreground">{t('theme.socialHint')}</p>
    </fieldset>
  );
}

/** A line-awesome icon by its class ("las la-truck"). */
export function IconInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (icon: string) => void;
  disabled?: boolean | undefined;
}) {
  const { t } = useLocale();
  const id = useId();
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className={fieldLabel}>
        {t('section.icon')}
      </label>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        placeholder="las la-truck"
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-hint`} className="mt-1 text-[13px] text-muted-foreground">
        {t('section.iconHint')}
      </p>
    </div>
  );
}
