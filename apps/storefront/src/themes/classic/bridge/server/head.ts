// Our head tags for a template (phase-3-plan §3.6): the title with the
// store's name, canonical and hreflang for pages that have one in each
// language, noindex, Open Graph and JSON-LD.
import type { StoreRoute } from "@managemind/shared/storefront/urls";
import type { Locale } from "@managemind/shared/i18n";
import { absolute, alternates, href } from "../../../../lib/links";
import type { PageContext } from "../../../../lib/page";
import type { Head } from "../../../../lib/seo";

export function pageHead(
    ctx: PageContext,
    input: {
        /** The page's own title; the store's name follows it. Null for the home page. */
        title: string | null;
        description?: string | null;
        /** The page's route from a slug (null: no page in that language); null for pages with no canonical. */
        route?: ((slug: string | null) => StoreRoute | null) | null;
        slugs?: Partial<Record<Locale, string>> | null;
        noindex: boolean;
        image?: string | null;
        type?: Head["type"];
        jsonLd?: object[];
    },
): Head {
    const store = ctx.layout.store.name;
    const langs = input.route ? alternates(ctx.link, input.route, input.slugs ?? null) : [];
    const own = input.route?.(input.slugs?.[ctx.locale] ?? input.slugs?.[ctx.defaultLocale] ?? null) ?? null;
    return {
        title: input.title ? `${input.title} - ${store}` : store,
        ...(input.description ? { description: input.description } : {}),
        canonical: own ? absolute(ctx.link, href(ctx.link, own)) : null,
        alternates: langs,
        noindex: input.noindex,
        ...(input.image ? { image: input.image } : {}),
        ...(input.type ? { type: input.type } : {}),
        ...(input.jsonLd ? { jsonLd: input.jsonLd } : {}),
    };
}
