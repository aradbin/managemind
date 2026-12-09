// The blog listings' ?query= and ?page= (blogs/posts/index.blade.php with
// BlogPostIndexViewModel, BlogCategoryPostsViewModel and BlogTagPostsViewModel),
// rendered in the browser from the cards the page carries in a <template>.
import { e } from "../lib/icon-html";
import { paginationHtml } from "../lib/pagination-html";
import { trans } from "../lib/trans";

/** BlogPostIndexViewModel::NUMBER_OF_TOTAL_BLOGS_IN_BLOGS_INDEX_PAGE */
const PER_PAGE = 10;

/** PHP's rawurlencode() (Arr::query() builds RFC 3986 query strings). */
const rawurlencode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/** LengthAwarePaginator::url() after withQueryString(): the request's query with page set (in place when it was there). */
function pageUrl(path: string, search: URLSearchParams, page: number): string {
    const query = new Map<string, string>();

    search.forEach((value, key) => query.set(key, value));
    query.set("page", String(page));

    return `${path}?${[...query].map(([key, value]) => `${rawurlencode(key)}=${rawurlencode(value)}`).join("&")}`;
}

/** Laravel's page resolver: a positive integer, or the first page. */
function currentPage(search: URLSearchParams): number {
    const page = search.get("page") ?? "";

    return /^\s*\d+\s*$/.test(page) && parseInt(page, 10) >= 1 ? parseInt(page, 10) : 1;
}

export function renderBlogIndex(index: HTMLElement, search: URLSearchParams): void {
    // TrimStrings + request()->filled('query')
    const query = (search.get("query") ?? "").trim();
    const page = currentPage(search);

    if (!query && page === 1) {
        return;
    }

    const cards = [...index.querySelector<HTMLTemplateElement>("template[data-blog-cards]")!.content.children] as HTMLElement[];
    const matches = query && index.dataset.blogSearchable === "true"
        ? cards.filter((card) => card.dataset.title!.toLowerCase().includes(query.toLowerCase()))
        : cards;
    const lastPage = Math.max(1, Math.ceil(matches.length / PER_PAGE));
    const pagePosts = matches.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    const heading = index.querySelector("h1")!;

    if (query) {
        heading.outerHTML = `<h1 class="mb-7.5 text-xl font-normal text-neutral-500">
                            ${e(trans("storefront::blog.search_results_for"))}
                            <span class="font-medium text-neutral-900">${e(query)}</span>
                        </h1>`;
    }

    // Everything between the heading and the templates.
    [...index.children].forEach((child) => {
        if (child.tagName !== "H1" && child.tagName !== "TEMPLATE") {
            child.remove();
        }
    });

    const firstTemplate = index.querySelector("template")!;

    if (pagePosts.length === 0) {
        index.insertBefore(index.querySelector<HTMLTemplateElement>("template[data-blog-empty]")!.content.cloneNode(true), firstTemplate);

        return;
    }

    const grid = document.createElement("div");

    grid.className = "grid grid-cols-1 gap-x-5 gap-y-8 @[540px]:grid-cols-2 @[820px]:grid-cols-3 @[1150px]:grid-cols-4";
    grid.dataset.blogGrid = "";
    pagePosts.forEach((card) => {
        const clone = card.cloneNode(true) as HTMLElement;

        clone.removeAttribute("data-title");
        grid.append(clone);
    });

    index.insertBefore(grid, firstTemplate);
    firstTemplate.insertAdjacentHTML("beforebegin", paginationHtml(page, lastPage, (number) => pageUrl(index.dataset.blogPath!, search, number), "mt-7.5"));
}

/** The sidebar's search box: value="{{ request('query') }}". */
export function fillBlogSearch(search: URLSearchParams): void {
    document.querySelectorAll<HTMLInputElement>("input[data-blog-search]").forEach((input) => {
        input.value = (search.get("query") ?? "").trim();
        input.setAttribute("value", input.value);
    });
}
