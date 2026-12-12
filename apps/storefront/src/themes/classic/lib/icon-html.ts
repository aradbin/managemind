// The markup of components/Icon.astro, for HTML written in the browser.
import { iconNodes } from "./icons";
import { cx } from "./cx";

export function iconHtml(name: string, className = "", attributes = ""): string {
    return `<svg
    class="${cx("lucide shrink-0", className)}"${attributes ? ` ${attributes}` : ""}
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
>${iconNodes(name)}</svg>`;
}

/** Blade's e(). */
export const e = (value: unknown) =>
    String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
