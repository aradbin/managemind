import noUiSlider from "nouislider";
import type { ProductIndexMixin, PriceRange } from "../types";

export default (): ProductIndexMixin => ({
    priceRange: null as PriceRange | null,

    get filteringByPrice() {
        return (
            this.priceRange !== null &&
            (this.queryParams.fromPrice > this.priceRange.min ||
                this.queryParams.toPrice < this.priceRange.max)
        );
    },

    initPriceFilter() {
        noUiSlider.create(this.$refs.priceRange, {
            connect: true,
            direction: window.FleetCart.rtl ? "rtl" : "ltr",
            start: [0, 1],
            step: 1,
            range: {
                min: [0],
                max: [1],
            },
            format: {
                to: (value: number) => Math.round(value),
                from: (value: string) => Number(value),
            },
            // Ours: the handles are named for screen readers.
            handleAttributes: [
                { "aria-label": this.$refs.priceRange.dataset.labelFrom ?? "" },
                { "aria-label": this.$refs.priceRange.dataset.labelTo ?? "" },
            ],
        });

        this.$refs.priceRange.noUiSlider.disable();

        this.$refs.priceRange.noUiSlider.on("slide", (values, handle) => {
            const value = Number(values[handle]);

            if (handle === 0) {
                this.queryParams.fromPrice = value;
            } else {
                this.queryParams.toPrice = value;
            }
        });

        this.$refs.priceRange.noUiSlider.on("change", () => {
            this.fetchProducts();
        });
    },

    hidePriceFilterSkeleton() {
        document.querySelector(".price-filter-skeleton")?.remove();
    },

    setPriceRange(priceRange: PriceRange) {
        if (this.priceRange?.min === priceRange.min && this.priceRange?.max === priceRange.max) {
            return;
        }

        this.hidePriceFilterSkeleton();

        const slider = this.$refs.priceRange.noUiSlider;

        const prices = this.filteringByPrice
            ? [this.queryParams.fromPrice, this.queryParams.toPrice]
            : [priceRange.min, priceRange.max];

        this.priceRange = priceRange;

        slider.updateOptions(
            {
                range: {
                    min: priceRange.min,
                    max: Math.max(priceRange.max, priceRange.min + 1),
                },
            },
            false
        );

        slider.set(prices, false);

        [this.queryParams.fromPrice, this.queryParams.toPrice] = (slider.get() as number[]).map(Number);

        if (priceRange.min === priceRange.max) {
            slider.disable();
        } else {
            slider.enable();
        }
    },

    updatePriceRange() {
        if (this.queryParams.fromPrice < 0) {
            this.queryParams.fromPrice = 0;
        }

        if (this.queryParams.toPrice < 0) {
            this.queryParams.toPrice = 0;
        }

        this.$refs.priceRange.noUiSlider.set([this.queryParams.fromPrice, this.queryParams.toPrice]);
        this.fetchProducts();
    },

    toggleAttributeFilter(slug: string, value: string) {
        if (!this.queryParams.attribute.hasOwnProperty(slug)) {
            this.queryParams.attribute[slug] = [];
        }

        if (this.queryParams.attribute[slug].includes(value)) {
            this.queryParams.attribute[slug].splice(
                this.queryParams.attribute[slug].indexOf(value),
                1
            );
        } else {
            this.queryParams.attribute[slug].push(value);
        }

        this.fetchProducts({ updateAttributeFilters: false });
    },

    isFilteredByAttribute(slug: string, value: string) {
        if (!this.queryParams.attribute.hasOwnProperty(slug)) {
            return false;
        }

        return this.queryParams.attribute[slug].includes(value);
    },
});
