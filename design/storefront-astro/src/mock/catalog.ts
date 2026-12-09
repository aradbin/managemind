import productData from "../data/products.json";
import catalogData from "../data/catalog.json";

export type Product = (typeof productData)[keyof typeof productData] & Record<string, any>;

const catalog = productData as unknown as Record<string, Product>;

export function product(id: number | string): Product {
    const found = catalog[String(id)];

    if (!found) {
        throw new Error(`Unknown product [${id}].`);
    }

    return found;
}

export function products(ids: number[]): Product[] {
    return ids.map((id) => product(id));
}

export function allProducts(): Product[] {
    return Object.values(catalog);
}

/*
 * The product listing's search index: for every product, the categories, brand,
 * tags, attribute values and prices the /products filters look at.
 */
export type CategoryNode = { name: string; slug: string; banner: Record<string, unknown> | null; items: CategoryNode[] };

export type ProductIndexEntry = {
    categories: string[];
    brand: string | null;
    tags: string[];
    attributes: Record<string, string[]>;
    prices: number[];
};

export const listing = catalogData as unknown as {
    tree: CategoryNode[];
    brands: Record<string, { name: string; banner: string }>;
    tags: Record<string, string>;
    products: Record<string, ProductIndexEntry>;
    sorts: Record<"alphabetic" | "latest" | "pricelowtohigh" | "pricehightolow", number[]>;
    categoryAttributes: Record<string, { id: number; slug: string; name: string; values: { id: number; value: string }[] }[]>;
};

export function flattenCategories(nodes: CategoryNode[] = listing.tree): CategoryNode[] {
    return nodes.flatMap((node) => [node, ...flattenCategories(node.items)]);
}

export function indexEntry(id: number | string): ProductIndexEntry {
    return listing.products[String(id)];
}
