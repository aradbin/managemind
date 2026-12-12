// Recently viewed: a product page keeps its card, per language, in the
// browser's storage (per store), newest first, for 60 days. Storage can be
// missing or full; then there is simply no history. No DOM.

interface Entry<V> {
  id: string;
  /** When it was last viewed (ms). */
  at: number;
  views: { bn?: V; en?: V };
}

export const KEEP = 12;
const MAX_AGE = 60 * 86_400_000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function local(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function recentlyViewed<V>(store: string, storage: Store | null = local(), now = Date.now) {
  const key = `mm_recent:${store}`;
  const read = (): Entry<V>[] => {
    try {
      const list = JSON.parse(storage?.getItem(key) ?? '[]') as Entry<V>[];
      const t = now();
      return Array.isArray(list) ? list.filter((e) => e?.id && t - e.at < MAX_AGE) : [];
    } catch {
      return [];
    }
  };
  const write = (list: Entry<V>[]) => {
    try {
      if (list.length) storage?.setItem(key, JSON.stringify(list.slice(0, KEEP)));
      else storage?.removeItem(key);
    } catch {
      // Private windows and full storage: no history, nothing else breaks.
    }
  };
  return {
    /** A product page: remember this product's card in the page's language. */
    remember(id: string, locale: 'bn' | 'en', view: V) {
      const list = read();
      const old = list.find((e) => e.id === id);
      const entry: Entry<V> = { id, at: now(), views: { ...old?.views, [locale]: view } };
      write([entry, ...list.filter((e) => e.id !== id)]);
    },
    /** The last ones seen in this language, skipping `except`. */
    list(locale: 'bn' | 'en', options: { except?: string; limit?: number } = {}): V[] {
      return read()
        .filter((e) => e.id !== options.except)
        .map((e) => e.views[locale])
        .filter((v): v is V => Boolean(v))
        .slice(0, options.limit ?? KEEP);
    },
    /** The products' IDs, newest first. */
    ids: (): string[] => read().map((e) => e.id),
    clear: () => write([]),
  };
}
