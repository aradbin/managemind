import { compose, generateUid } from "../../../functions";
import "../../../components/ProductCard";
import "../../../components/Pagination";
import filters from "./mixins/filters";
import type { Category, ProductIndexInitialData } from "../../../types/models";
import type { ProductIndexMixin } from "./types";

const {
    initialQuery,
    initialBrandName,
    initialBrandBanner,
    initialBrandSlug,
    initialCategoryName,
    initialCategoryBanner,
    initialCategorySlug,
    initialTagName,
    initialTagSlug,
    initialAttribute,
    initialSort,
    initialPage,
    initialPerPage,
    initialViewMode,
    initialInStock,
    initialOnSale,
} = FleetCart.data as unknown as ProductIndexInitialData;

Alpine.data("ProductIndex", (): any =>
    compose(
        <ProductIndexMixin>{
            fetchingProducts: false,
            products: { data: [] },
            attributeFilters: [],
            initialBrandName,
            initialTagName,
            brandBanner: initialBrandBanner,
            categoryName: initialCategoryName,
            categoryBanner: initialCategoryBanner,
            viewMode: initialViewMode,
            currentPage: initialPage,
            queryParams: {
                query: initialQuery,
                brand: initialBrandSlug,
                category: initialCategorySlug,
                tag: initialTagSlug,
                attribute: initialAttribute,
                fromPrice: null,
                toPrice: null,
                sort: initialSort,
                perPage: initialPerPage,
                page: initialPage,
                inStock: initialInStock,
                onSale: initialOnSale,
            },

            get emptyProducts() {
                return this.products.data.length === 0;
            },

            get totalPage() {
                return Math.ceil(this.products.total / this.queryParams.perPage);
            },

            get showingResults() {
                if (this.emptyProducts) {
                    return;
                }

                return trans("storefront::products.showing_results", {
                    from: this.products.from,
                    to: this.products.to,
                    total: this.products.total,
                });
            },

            init() {
                this.initPriceFilter();
                this.fetchProducts();
            },

            uid() {
                return generateUid();
            },

            changeSort(value: string) {
                this.queryParams.sort = value;
                this.fetchProducts();
            },

            changePerPage(value: number) {
                this.currentPage = 1;
                this.queryParams.perPage = value;
                this.queryParams.page = 1;
                this.fetchProducts();
            },


            changeCategory(category: Category) {
                const url = new URL(window.location.href);
                const prevCategorySlug = this.queryParams.category;

                this.categoryName = category.name;
                this.categoryBanner = category.banner.path;
                this.currentPage = 1;
                this.queryParams.query = null;
                this.queryParams.category = category.slug;
                this.queryParams.attribute = {};
                this.queryParams.page = 1;
                this.fetchProducts();

                if (url.pathname.includes(`/categories/${prevCategorySlug}/products`)) {
                    url.pathname = url.pathname.replace(
                        prevCategorySlug,
                        category.slug
                    );

                    window.history.replaceState(null, "", url.toString());

                    return;
                }

                url.searchParams.set("category", category.slug);
                window.history.replaceState({}, "", url);
            },

            /** Ours: In stock and On sale start again from the first page. */
            toggleFlag(flag: "inStock" | "onSale") {
                this.queryParams[flag] = !this.queryParams[flag];
                this.currentPage = 1;
                this.queryParams.page = 1;
                this.fetchProducts();
            },

            changePage(page: number) {
                this.currentPage = page;
                this.queryParams.page = page;
                this.fetchProducts();
            },

            async fetchProducts(
                options: { updateAttributeFilters: boolean } = { updateAttributeFilters: true }
            ) {
                this.fetchingProducts = true;

                try {
                    const response = await axios.get(`/products`, {
                        params: {
                            ...this.queryParams,
                            ...(!this.filteringByPrice && { fromPrice: null, toPrice: null }),
                        },
                    });

                    this.products = response.data.products;
                    this.setPriceRange(response.data.price_range);

                    if (options.updateAttributeFilters) {
                        this.attributeFilters = response.data.attributes;
                    }
                } catch (error) {
                    if (axios.isAxiosError(error)) {
                        notify(error.response?.data.message);
                    }
                } finally {
                    this.fetchingProducts = false;
                }
            },
        },
        filters()
    )
);
