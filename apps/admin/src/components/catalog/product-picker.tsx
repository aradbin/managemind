// Products a product suggests: its up-sells or cross-sells, in order. The
// chosen ones are listed by name (one request for all of them); "Add a
// product" opens a search like the order form's (variant-picker.tsx).
import { CATALOG_LIMITS } from '@managemind/shared/catalog';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Search, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useLocale } from '../../i18n';
import { api, unwrap } from '../../lib/api';
import { pick } from '../../lib/catalog';
import { Button } from '../ui/button';
import { Popover } from '../ui/popover';

const named = (ids: string[]) => ({
  queryKey: ['products-named', [...ids].sort()] as const,
  queryFn: async () =>
    unwrap(
      await api.GET('/v1/admin/products', {
        params: { query: { id: ids, status: 'any', limit: CATALOG_LIMITS.relatedPerProduct } },
      }),
    ).items,
  enabled: ids.length > 0,
  staleTime: 60_000,
});

const search = (q: string) => ({
  queryKey: ['product-search', q] as const,
  queryFn: async () =>
    unwrap(await api.GET('/v1/admin/products', { params: { query: { q, limit: 10 } } })).items,
  enabled: q.trim().length > 0,
  staleTime: 10_000,
});

export function ProductPicker({
  label,
  hint,
  value,
  onChange,
  exclude,
  disabled,
}: {
  label: string;
  hint: string;
  value: string[];
  onChange: (ids: string[]) => void;
  /** The product being edited: it can't suggest itself. */
  exclude: string;
  disabled?: boolean | undefined;
}) {
  const { t, locale } = useLocale();
  const headingId = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const chosen = useQuery(named(value));
  const results = useQuery(search(q));
  const title = (id: string) => {
    const p = chosen.data?.find((x) => x.id === id);
    return p ? (pick(p.titles, locale) ?? '—') : '…';
  };
  const move = (i: number, by: -1 | 1) => {
    const next = [...value];
    const [item] = next.splice(i, 1);
    if (item) next.splice(i + by, 0, item);
    onChange(next);
  };
  const show = (next: boolean) => {
    setOpen(next);
    setText('');
    setQ('');
  };
  const full = value.length >= CATALOG_LIMITS.relatedPerProduct;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-labelledby={headingId}>
      <div>
        <p id={headingId} className="text-sm font-medium">
          {label}
        </p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {value.length > 0 && (
        <ol className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {value.map((id, i) => (
            <li key={id} className="flex min-h-10 items-center gap-1 py-1 pr-1 pl-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{title(id)}</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t('product.relatedUp', { name: title(id) })}
                disabled={disabled || i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp aria-hidden className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t('product.relatedDown', { name: title(id) })}
                disabled={disabled || i === value.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown aria-hidden className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t('product.relatedRemove', { name: title(id) })}
                disabled={disabled}
                onClick={() => onChange(value.filter((x) => x !== id))}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      {!full && (
        <Popover.Root open={open} onOpenChange={show}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={disabled}
              className="flex h-11 w-full items-center gap-2 rounded-[10px] border border-dashed border-input px-3 text-left text-[15px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50 md:h-10 md:text-sm"
            >
              <Plus aria-hidden className="size-4" />
              {t('product.relatedAdd')}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              sideOffset={4}
              collisionPadding={8}
              aria-label={t('product.relatedAdd')}
              className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-[max(var(--radix-popover-trigger-width),15rem)] flex-col overflow-hidden rounded-lg border border-border bg-popover text-foreground shadow-md"
            >
              <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 md:h-9">
                <Search aria-hidden className="size-4 shrink-0 opacity-50" />
                <input
                  // biome-ignore lint/a11y/noAutofocus: the list opened to be searched.
                  autoFocus
                  type="search"
                  aria-label={t('product.relatedSearch')}
                  aria-controls={listId}
                  placeholder={t('product.relatedSearch')}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  autoComplete="off"
                  className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground focus-visible:shadow-none md:text-sm"
                />
              </div>
              <div
                id={listId}
                role="listbox"
                aria-label={t('order.searchResults')}
                className="max-h-[280px] min-h-0 flex-1 overflow-y-auto p-1"
              >
                {q && results.isPending && (
                  <p role="status" className="px-2 py-5 text-center text-sm text-muted-foreground">
                    {t('loading')}
                  </p>
                )}
                {q && results.data?.length === 0 && (
                  <p className="px-2 py-5 text-center text-sm text-muted-foreground">
                    {t('order.noProducts')}
                  </p>
                )}
                {results.data?.map((p) => {
                  const taken = p.id === exclude || value.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={value.includes(p.id)}
                      disabled={taken}
                      onClick={() => {
                        onChange([...value, p.id]);
                        show(false);
                      }}
                      className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm leading-5 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                    >
                      <span className="truncate">{pick(p.titles, locale) ?? '—'}</span>
                    </button>
                  );
                })}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </fieldset>
  );
}
