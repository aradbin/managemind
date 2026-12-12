// <x-storefront::pagination> (a LengthAwarePaginator's links), as HTML written
// in the browser for pages whose ?page= the server would have read.
import { e, iconHtml } from "./icon-html";
import { cx } from "./cx";
import { trans } from "./trans";

/** Laravel's UrlWindow (onEachSide 3) as the pagination's page links. */
function pageLinks(current: number, last: number): (number | "...")[] {
    const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

    if (last < 14) return range(1, last);
    // $window = onEachSide + 4
    if (current <= 7) return [...range(1, 10), "...", last - 1, last];
    if (current > last - 7) return [1, 2, "...", ...range(last - 9, last)];

    return [1, 2, "...", ...range(current - 3, current + 3), "...", last - 1, last];
}

/** <x-storefront::pagination.link>. */
function link(content: string, { href = null as string | null, active = false, disabled = false, attributes = "", className = "" } = {}): string {
    const state = `${active ? ' aria-current="page"' : ""}${disabled ? ' aria-disabled="true"' : ""}`;

    if (href && !active && !disabled) {
        return `<li${state}>
        <a
            href="${e(href)}"
            class="${cx("flex size-8 items-center justify-center rounded-default border border-neutral-200 bg-white text-sm transition-all duration-150 hover:border-primary", className)}"${attributes ? ` ${attributes}` : ""}
        >
            ${content}
        </a>
    </li>`;
    }

    return `<li${state}>
        <span
            class="${cx("flex size-8 items-center justify-center rounded-default border text-sm", { "border-primary bg-primary text-white": active, "cursor-default border-neutral-200 bg-white": !active }, className)}"${attributes ? ` ${attributes}` : ""}
        >
            ${content}
        </span>
    </li>`;
}

/** The whole <nav>, or "" when there is one page (hasPages()). */
export function paginationHtml(current: number, last: number, pageUrl: (page: number) => string, navClass = ""): string {
    if (last <= 1) {
        return "";
    }

    return `<nav${navClass ? ` class="${navClass}"` : ""}>
        <ul class="flex flex-wrap justify-end gap-1.25">
            ${link(iconHtml("chevron-down", "size-4 rotate-90 rtl:-rotate-90"), {
                href: current > 1 ? pageUrl(current - 1) : null,
                disabled: current <= 1,
                attributes: `rel="prev" aria-label="${e(trans("storefront::layouts.prev"))}"`,
                className: "text-neutral-500 hover:text-primary",
            })}

            ${pageLinks(current, last)
                .map((page) => (page === "..." ? link("...", { disabled: true }) : link(String(page), { href: pageUrl(page), active: page === current })))
                .join("\n            ")}

            ${link(iconHtml("chevron-down", "size-4 -rotate-90 rtl:rotate-90"), {
                href: current < last ? pageUrl(current + 1) : null,
                disabled: current >= last,
                attributes: `rel="next" aria-label="${e(trans("storefront::layouts.next"))}"`,
                className: "text-neutral-500 hover:text-primary",
            })}
        </ul>
    </nav>`;
}
