import site from "../data/site.json";

const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: site.currency });

/** Money::format() for the store currency: "$1,499.00". */
export function formatMoney(amount: number): string {
    return formatter.format(amount);
}

/** A Money JSON amount ("1499.0000" or null) as a number, like Money::amount(). */
export function amountOf(money: { amount: string | number | null } | null | undefined): number {
    return Number(money?.amount ?? 0);
}
