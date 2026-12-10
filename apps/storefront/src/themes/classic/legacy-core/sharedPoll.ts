
 // Cross-tab coordinated polling.


type CacheEntry<T> = {
    at: number;
    data: T;
};

export type SharedPollOptions<T> = {
    name: string;
    userId: string | number;
    // The server renders the text in the page language, so each language gets
    // its own cache; an /en tab and an /ar tab never show each other's text.
    locale: string;
    intervalMs: number;
    fetcher: () => Promise<T>;
    onFetched?: (next: T, previous: CacheEntry<T> | null) => void;
};

export type SharedPoll<T> = {
    get(force?: boolean): Promise<T>;
    peek(): T | undefined;
    subscribe(listener: (data: T) => void): () => void;
};

const PREFIX = "fleetcart:poll:";
const FRESHNESS_RATIO = 0.9;

export function createSharedPoll<T>(options: SharedPollOptions<T>): SharedPoll<T> {
    const namespace = `${PREFIX}${options.name}:`;
    const userPrefix = `${namespace}${options.userId}:`;
    const key = `${userPrefix}${options.locale}`;
    const listeners = new Set<(data: T) => void>();
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(key);

    removeOtherUsersEntries(namespace, userPrefix);

    function read(): CacheEntry<T> | null {
        try {
            const raw = window.localStorage.getItem(key);

            return raw ? (JSON.parse(raw) as CacheEntry<T>) : null;
        } catch {
            return null;
        }
    }

    function write(entry: CacheEntry<T>): void {
        try {
            window.localStorage.setItem(key, JSON.stringify(entry));
        } catch {
            // Storage full or blocked: tabs just fall back to polling on their own.
        }
    }

    function notify(data: T): void {
        listeners.forEach((listener) => listener(data));
    }

    function isFresh(entry: CacheEntry<T> | null): entry is CacheEntry<T> {
        return entry !== null && Date.now() - entry.at < options.intervalMs * FRESHNESS_RATIO;
    }

    async function fetchAndShare(): Promise<T> {
        const previous = read();
        const data = await options.fetcher();
        const entry = { at: Date.now(), data };

        write(entry);
        channel?.postMessage(entry);
        options.onFetched?.(data, previous);

        return data;
    }

    async function get(force = false): Promise<T> {
        if (!force) {
            const cached = read();

            if (isFresh(cached)) {
                return cached.data;
            }
        }

        if (!("locks" in navigator)) {
            return fetchAndShare();
        }

        // Only one tab fetches at a time; the others re-check the cache it filled.
        return navigator.locks.request(key, async () => {
            if (!force) {
                const cached = read();

                if (isFresh(cached)) {
                    return cached.data;
                }
            }

            return fetchAndShare();
        });
    }

    channel?.addEventListener("message", (event: MessageEvent<CacheEntry<T>>) => {
        notify(event.data.data);
    });

    // Fallback for browsers without BroadcastChannel.
    if (channel === null) {
        window.addEventListener("storage", (event) => {
            if (event.key !== key || event.newValue === null) {
                return;
            }

            try {
                notify((JSON.parse(event.newValue) as CacheEntry<T>).data);
            } catch {
                // Ignore malformed entries.
            }
        });
    }

    return {
        get,
        peek: () => read()?.data,
        subscribe(listener) {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
    };
}

// Keeps the current user's entries in every language (other tabs may use them);
// also drops entries from before the key included the locale.
function removeOtherUsersEntries(namespace: string, userPrefix: string): void {
    try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
            const storedKey = window.localStorage.key(i);

            if (storedKey !== null && storedKey.startsWith(namespace) && !storedKey.startsWith(userPrefix)) {
                window.localStorage.removeItem(storedKey);
            }
        }
    } catch {
        // Storage unavailable: nothing to clean.
    }
}
