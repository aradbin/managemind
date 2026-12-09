import "../../../../components/Countdown";
import ProductMixin from "../../../../mixins/ProductMixin";
import type { ProductCardData } from "../../../../types/models";

Alpine.data("FlashSaleProductCard", (product: ProductCardData): any => ({
    ...ProductMixin(product),

    get endDate() {
        return this.product.pivot.end_date;
    },

    get remaining() {
        return Math.max(this.product.pivot.qty - this.product.pivot.sold, 0);
    },

    get progress() {
        return (this.product.pivot.sold / this.product.pivot.qty) * 100 + "%";
    },
}));
