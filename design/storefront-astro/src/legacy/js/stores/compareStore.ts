import type { ProductCardData, AttributeFilter } from "../types/models";

Alpine.store("compare", {
    compareList: [] as number[],
    products: {} as Record<number, ProductCardData>,
    attributes: [] as AttributeFilter[],
    fetchingCompareList: true,
    fetchedCompareProducts: false,

    get isEmptyCompareList() {
        return this.compareList.length === 0;
    },

    get count() {
        return this.fetchingCompareList
            ? FleetCart.compareCount
            : this.compareList.length;
    },

    init() {
        this.fetchCompareList();
    },

    async fetchCompareProducts() {
        const { data } = await axios.get("/compare/products");

        this.fetchedCompareProducts = true;
        this.products = data.products;
        this.attributes = data.attributes;
    },

    async fetchCompareList() {
        try {
            this.fetchingCompareList = true;

            const { data } = await axios.get("/compare/products?as=ids");

            this.compareList = data;
        } catch {
            // Handle error
        } finally {
            this.fetchingCompareList = false;
        }
    },

    inCompareList(id: number) {
        return this.compareList.includes(id);
    },

    async syncCompareList(id: number) {
        if (this.inCompareList(id)) {
            this.removeFromCompareList(id);

            return;
        }

        this.addToCompareList(id);
    },

    addToCompareList(id: number) {
        this.compareList.push(id);

        axios
            .post("/compare/products", {
                productId: id,
            })
            .then(() => {
                if (window.location.pathname.endsWith("/compare")) {
                    this.fetchCompareProducts();
                }
            });
    },

    async removeFromCompareList(id: number) {
        delete this.products[id];
        this.compareList.splice(this.compareList.indexOf(id), 1);
        await axios.delete(`/compare/products/${id}`);
    },
});
