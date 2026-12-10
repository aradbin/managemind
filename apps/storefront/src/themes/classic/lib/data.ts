import site from "../data/site.json";
import home from "../data/home.json";
import catalogData from "../data/catalog.json";
import productData from "../data/products.json";

export { site, home };

/** Category tree, brands, tags and the product search index (see src/mock/catalog.ts). */
export const catalog = catalogData as any;

/** Product card data, by id. */
export const productsById = productData as unknown as Record<string, any>;

export type MenuItem = {
    name: string;
    url: string;
    target: string | null;
    icon?: string | null;
    sub?: SubMenu | null;
};

export type SubMenu =
    | { type: "dropdown"; items: MenuItem[] }
    | { type: "fluid"; background: string | null; items: { name: string; url: string; target: string | null; items: { name: string; url: string }[] }[] };
