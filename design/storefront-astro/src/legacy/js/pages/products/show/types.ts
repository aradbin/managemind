import type { Product, ProductVariant } from "../../../types/models";

export type ProductProps = {
    product: Product;
    variant: ProductVariant | null;
    reviewCount: number;
    avgRating: number;
    flashSalePrice: string;
};

export type ProductShowMixin = ThisType<any> & Record<string, unknown>;
