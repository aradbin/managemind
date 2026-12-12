// The products a shopper compares (theme-replacement-plan D4, T3): their IDs
// in the browser's storage, per store, oldest first, at most four (adding a
// fifth drops the oldest). Storage can be missing or full; then the list
// lasts only as long as the page. No DOM.

export const MAX_COMPARE = 4;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function local(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function compareList(store: string, storage: Store | null = local()) {
  const key = `mm_compare:${store}`;
  let memory: string[] = [];
  const read = (): string[] => {
    try {
      const raw = storage?.getItem(key);
      if (raw == null) return memory;
      const list = JSON.parse(raw) as unknown;
      return Array.isArray(list)
        ? list.filter((id): id is string => typeof id === 'string').slice(-MAX_COMPARE)
        : [];
    } catch {
      return memory;
    }
  };
  const write = (ids: string[]) => {
    memory = ids;
    try {
      storage?.setItem(key, JSON.stringify(ids));
    } catch {
      // Full or blocked: the list stays in memory.
    }
  };
  return {
    ids: read,
    add(id: string) {
      write([...read().filter((x) => x !== id), id].slice(-MAX_COMPARE));
    },
    remove(id: string) {
      write(read().filter((x) => x !== id));
    },
    /** Keeps only the IDs still for sale (the API leaves the others out). */
    keep(ids: string[]) {
      const live = new Set(ids);
      write(read().filter((x) => live.has(x)));
    },
  };
}
