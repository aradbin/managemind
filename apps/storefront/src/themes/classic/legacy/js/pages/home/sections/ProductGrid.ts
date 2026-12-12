import { chunk } from "lodash-es";
import ProductTabsMixin, { Tab } from "../../../mixins/ProductTabsMixin";
import "../../../components/ProductCard";

Alpine.data("ProductGrid", (tabs: Tab[]): any => ({
    ...ProductTabsMixin(tabs),

    get columns() {
        return chunk(this.products, 2);
    },

    init() {
        this.changeTab(0);
    },

    url(tabIndex: number) {
        return `/storefront/product-grid/${this.$root.dataset.section}/tabs/${tabIndex + 1}`;
    },

    selector() {
        return ".grid-products";
    },
}));
