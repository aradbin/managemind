import type { ProductShowMixin, ProductProps } from "../types";

export default ({ flashSalePrice }: ProductProps): ProductShowMixin => ({
    optionPrices: {},

    get productPrice() {
        return this.hasSpecialPrice
            ? this.item.selling_price.inCurrentCurrency.amount
            : this.item.price.inCurrentCurrency.amount;
    },

    get regularPrice() {
        const productPrice = this.item.price.inCurrentCurrency.amount;

        if (
            this.hasAnyOption &&
            !this.hasSpecialPrice &&
            this.hasAnyOptionPrice
        ) {
            return productPrice + this.optionsPrice;
        }

        return productPrice;
    },

    get hasSpecialPrice() {
        return (
            this.product.is_in_flash_sale ||
            this.item.special_price !== null
        );
    },

    get hasPercentageSpecialPrice() {
        return this.item.has_percentage_special_price;
    },

    get discountPercent() {
        const regularPrice = Number(this.regularPrice);

        if (!this.hasSpecialPrice || !regularPrice) {
            return 0;
        }

        return Math.round((1 - Number(this.specialPrice) / regularPrice) * 100);
    },

    get specialPrice() {
        let productPrice = this.item.selling_price.inCurrentCurrency.amount;

        if (flashSalePrice && !this.hasAnyVariant) {
            productPrice = flashSalePrice;
        }

        if (
            this.hasAnyOption &&
            this.hasSpecialPrice &&
            this.hasAnyOptionPrice
        ) {
            return productPrice + this.optionsPrice;
        }

        return productPrice;
    },

    get hasAnyOptionPrice() {
        return Object.keys(this.optionPrices).length !== 0;
    },

    get optionsPrice() {
        return Object.values(this.optionPrices).reduce(
            (total: any, value: any) => total + value,
            0
        );
    },

    productPriceWithOptionsPrice() {
        const cartItemoptions = Object.entries(this.cartItemForm.options as any);

        cartItemoptions.forEach(([key, value]: [string, any]) => {
            const option = this.product.options.find(
                ({ id }) => id === Number(key)
            );

            if (
                ["field", "textarea", "date", "date_time", "time"].includes(
                    option.type
                )
            ) {
                if (!Boolean(this.cartItemForm.options[option.id])) {
                    delete this.optionPrices[option.id];

                    return;
                }

                const optionValue = option.values[0];

                const price =
                    optionValue.price?.inCurrentCurrency?.amount ??
                    (+optionValue.price / 100) * this.productPrice;

                this.optionPrices[key] = price;

                return;
            }

            if (
                ["dropdown", "radio", "radio_custom"].includes(option.type)
            ) {
                const optionValue = option.values.find(
                    ({ id }) => id === Number(value)
                );

                const price =
                    optionValue.price?.inCurrentCurrency?.amount ??
                    (+optionValue.price / 100) * this.productPrice;

                this.optionPrices[key] = price;

                return;
            }

            if (
                ["checkbox", "checkbox_custom", "multiple_select"].includes(
                    option.type
                ) &&
                value.length !== 0
            ) {
                const values = this.product.options
                    .find(({ id }) => id === Number(key))
                    .values.filter((data) => value.includes(data.id));

                const price = values.reduce(
                    (accumulator, value) =>
                        accumulator +
                        (value.price?.inCurrentCurrency?.amount ??
                            (+value.price / 100) * this.productPrice),
                    0
                );

                this.optionPrices[key] = price;
            }
        });
    },
});
