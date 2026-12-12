import ProductMixin from "../../../../mixins/ProductMixin";
import type { ProductCardData } from "../../../../types/models";

Alpine.data("WishlistItem", (product: ProductCardData): any => ({
    ...ProductMixin(product),
}));
