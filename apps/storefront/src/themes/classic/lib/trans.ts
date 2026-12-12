// Port of Laravel's trans() for the storefront's language files, in the
// page's language: lang/ holds the template's English lines (converted from
// modules/Storefront/lang/en/*.php to JSON), lang-bn/ the same keys in
// Bangla. A line missing in Bangla falls back to English.
import { number } from "../../../lib/format";
import { pageCtx } from "../../../lib/request-scope";

// lang/*.json are the storefront's files; lang/<module>/*.json another module's.
const files = {
    en: import.meta.glob<Record<string, unknown>>("../lang/**/*.json", { eager: true, import: "default" }),
    bn: import.meta.glob<Record<string, unknown>>("../lang-bn/**/*.json", { eager: true, import: "default" }),
};

const groups: Record<"en" | "bn", Record<string, Record<string, unknown>>> = { en: {}, bn: {} };

for (const locale of ["en", "bn"] as const) {
    for (const [path, data] of Object.entries(files[locale])) {
        const [, module = "storefront", group] = path.match(/\.\.\/lang(?:-bn)?\/(?:([^/]+)\/)?([^/]+)\.json$/)!;

        groups[locale][`${module}::${group}`] = data;
    }
}

function lookup(locale: "en" | "bn", namespace: string, group: string, segments: string[]): unknown {
    let line: unknown = groups[locale][`${namespace}::${group}`];

    for (const segment of segments) {
        line = (line as Record<string, unknown> | undefined)?.[segment];
    }

    return line;
}

export function trans(key: string, replace: Record<string, string | number> = {}): any {
    const [namespace, path] = key.includes("::") ? key.split("::") : ["storefront", key];
    const [group, ...segments] = path.split(".");

    const locale = pageCtx().locale;
    let line = lookup(locale, namespace, group, segments);

    if (line === undefined && locale !== "en") {
        line = lookup("en", namespace, group, segments);
    }

    // Like Laravel, a key that names a group of lines returns them all.
    if (line !== null && typeof line === "object") {
        return line;
    }

    if (typeof line !== "string") {
        return key;
    }

    for (const [name, value] of Object.entries(replace)) {
        line = (line as string).replaceAll(`:${name}`, shown(value));
    }

    return line as string;
}

/** A replacement as the page shows it: numbers in the store's digits. */
function shown(value: string | number): string {
    return typeof value === "number" ? number(value, pageCtx().d) : String(value);
}

/** trans_choice() for "singular|plural" lines; :count is replaced with the count. */
export function transChoice(key: string, count: number, replace: Record<string, string | number> = {}): string {
    const [one, many = one] = String(trans(key)).split("|");
    let line = count === 1 ? one : many;

    for (const [name, value] of Object.entries({ count, ...replace })) {
        line = line.replaceAll(`:${name}`, shown(value));
    }

    return line;
}

/** Same as trans(), as a JSON string literal for use inside Alpine expressions (Blade's @js). */
export function transJs(key: string): string {
    return js(trans(key));
}

/** PHP's json_encode() with the JSON_HEX_* flags Laravel's Js::from() uses. */
export function phpJson(value: unknown): string {
    return JSON.stringify(value)
        .replace(/[\u007f-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
        .replaceAll("/", "\\/")
        .replaceAll("<", "\\u003C")
        .replaceAll(">", "\\u003E")
        .replaceAll("&", "\\u0026")
        .replaceAll("'", "\\u0027")
        .replace(/\\"|"/g, (match) => (match === '"' ? '"' : "\\u0022"));
}

/** Blade's @js(): a value as a JavaScript expression, exactly as Laravel's Js::from() writes it. */
export function js(value: unknown): string {
    if (typeof value === "string") {
        return `'${phpJson(value).slice(1, -1)}'`;
    }

    if (value !== null && typeof value === "object") {
        return `JSON.parse('${phpJson(value).replaceAll('"', "\\u0022")}')`;
    }

    return JSON.stringify(value);
}

/** PHP's json_encode() with its default flags (escaped slashes and unicode), as `{{ $collection }}` writes it. */
export function jsonEncode(value: unknown): string {
    return JSON.stringify(value)
        .replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
        .replaceAll("/", "\\/");
}
