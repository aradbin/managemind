import site from "../data/site.json";

export type Money = {
    amount: number;
    formatted: string;
    currency: string;
    inCurrentCurrency: { amount: number; formatted: string; currency: string };
};

const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: site.currency });

export function money(amount: number): Money {
    const value = Math.round(amount * 100) / 100;
    const formatted = formatter.format(value);

    return { amount: value, formatted, currency: site.currency, inCurrentCurrency: { amount: value, formatted, currency: site.currency } };
}
