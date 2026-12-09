import ProductMixin from "../../../../mixins/ProductMixin";
import "../../../../components/ProductRating";
import type { ProductCardData } from "../../../../types/models";

Alpine.data("ReviewItem", (product: ProductCardData): any => ({
    ...ProductMixin(product),
}));
