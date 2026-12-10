// The #mm-shop JSON every page carries for the bridge's scripts (bridge/
// index.ts): the page's language and digits, its link prefix, the messages
// its scripts show, links, and what the store promises.
import type { ShopFacts } from "@managemind/core";
import { formatPhone } from "@managemind/shared";
import { geoFilePath } from "@managemind/shared/geo/version";
import { bn, en, type StoreMessageKey } from "../../../../i18n";
import { href } from "../../../../lib/links";
import type { PageContext } from "../../../../lib/page";

/** Messages every page's scripts use: errors, and the side cart. */
export const BASE_KEYS: StoreMessageKey[] = ["cart.error", "notFound.title", "card.choose", "cart.unavailable", "cart.insufficient", "cart.overLimit"];

export function shopConfig(ctx: PageContext, keys: StoreMessageKey[], facts: ShopFacts | null = null) {
    const { locale, defaultLocale, t, layout } = ctx;
    const terms = layout.pages.find((p) => p.kind === "terms");
    const phone = layout.store.profile.contactPhone ?? null;
    return {
        /** Keys the browser's storage (recently viewed). */
        store: layout.store.slug,
        locale,
        numerals: ctx.d.numerals,
        prefix: locale === defaultLocale ? "" : `/${locale}`,
        // Plural messages go as both forms: the script picks one by the count.
        msg: Object.fromEntries(
            [...new Set([...BASE_KEYS, ...keys])].map((k) => {
                const raw = (locale === "bn" ? bn : en)[k];
                return [k, typeof raw === "string" ? t(k) : { one: raw.one, other: raw.other }];
            }),
        ),
        links: {
            home: href(ctx.link, { kind: "home" }),
            search: href(ctx.link, { kind: "search" }),
            cart: href(ctx.link, { kind: "cart" }),
            checkout: href(ctx.link, { kind: "checkout" }),
            thanks: href(ctx.link, { kind: "thanks" }),
            track: href(ctx.link, { kind: "track" }),
            account: href(ctx.link, { kind: "account" }),
            terms: terms ? href(ctx.link, { kind: "page", slug: terms.slug }) : null,
        },
        shop: layout.shop,
        // The store's WhatsApp, for "Order on WhatsApp" (phase-9-plan §3.1.3).
        whatsapp: layout.storefront.chat.show !== "none" ? (layout.storefront.chat.whatsapp ?? null) : null,
        geo: geoFilePath(),
        phone: phone ? formatPhone(phone, ctx.d.numerals) : null,
        tel: phone,
        // Delivery zones in the page's language, cash on delivery, online payment and returns.
        facts: facts
            ? {
                  zones: facts.zones.map((z) => ({ name: z.name[locale], fee: z.fee, estimate: z.estimate?.[locale] ?? null })),
                  cod: facts.cod,
                  online: facts.online,
                  returnDays: facts.returns.shopperRequests ? facts.returns.windowDays : null,
              }
            : null,
    };
}

/** JSON for a <script type="application/json">, safe inside HTML. */
export const safeJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");
