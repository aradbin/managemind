// Money::format() for taka, in the store's digits: the bridge's Money
// amounts are in taka (FleetCart's unit), our prices in poisha.
import { pageCtx } from "../../../lib/request-scope";
import { number, price } from "../../../lib/format";

/** "৳1,499" (en) or "১,৪৯৯৳" (bn): whole taka show no decimals. */
export function formatMoney(amount: number): string {
    return price(Math.round(amount * 100), pageCtx().d);
}

/** A count or percentage in the store's digits. */
export function digits(value: number): string {
    return number(value, pageCtx().d);
}

/** A Money JSON amount (taka, or null) as a number, like Money::amount(). */
export function amountOf(money: { amount: string | number | null } | null | undefined): number {
    return Number(money?.amount ?? 0);
}
