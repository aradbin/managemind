import ProductTabsMixin, { Tab } from "../../../mixins/ProductTabsMixin";
import "../../../components/ProductCard";

Alpine.data("TabProductsRight", (tabs: Tab[]): any => ({
    ...ProductTabsMixin(tabs),

    init() {
        this.changeTab(0);
    },

    url(tabIndex: number) {
        return `/storefront/tab-products/sections/${2}/tabs/${tabIndex + 1}`;
    },

    selector() {
        return ".landscape-right-tab-products";
    },
}));
