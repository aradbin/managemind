// The "session": what the Laravel server keeps per visitor, kept in localStorage.

const PREFIX = "fleetcart:";

export function load<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(PREFIX + key);

        return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
        return fallback;
    }
}

export function save(key: string, value: unknown): void {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
}

export function flag(key: string): void {
    localStorage.setItem(PREFIX + key, "1");
}
