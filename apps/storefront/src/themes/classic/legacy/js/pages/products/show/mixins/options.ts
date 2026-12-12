import type { ProductShowMixin } from "../types";

export default (): ProductShowMixin => ({
    get hasAnyOption() {
        return this.product.options.length > 0;
    },

    updateSelectTypeOptionValue(optionId: number, event: Event) {
        this.cartItemForm.options = Object.assign(
            {},
            this.cartItemForm.options,
            {
                [optionId]: (event.target as HTMLInputElement).value,
            }
        );

        this.errors.clear(`options.${optionId}`);
    },

    customRadioTypeOptionValueIsActive(optionId: number, valueId: number) {
        if (!this.cartItemForm.options.hasOwnProperty(optionId)) {
            return false;
        }

        return this.cartItemForm.options[optionId] === valueId;
    },

    syncCustomRadioTypeOptionValue(optionId: number, valueId: number) {
        if (this.customRadioTypeOptionValueIsActive(optionId, valueId)) {
            delete this.cartItemForm.options[optionId];
        } else {
            this.cartItemForm.options = Object.assign(
                {},
                this.cartItemForm.options,
                {
                    [optionId]: valueId,
                }
            );

            this.errors.clear(`options.${optionId}`);
        }
    },

    customCheckboxTypeOptionValueIsActive(optionId: number, valueId: number) {
        if (!this.cartItemForm.options.hasOwnProperty(optionId)) {
            this.cartItemForm.options = Object.assign(
                {},
                this.cartItemForm.options,
                {
                    [optionId]: [],
                }
            );

            return false;
        }

        return this.cartItemForm.options[optionId].includes(valueId);
    },

    syncCustomCheckboxTypeOptionValue(optionId: number, valueId: number) {
        if (this.customCheckboxTypeOptionValueIsActive(optionId, valueId)) {
            this.cartItemForm.options[optionId].splice(
                this.cartItemForm.options[optionId].indexOf(valueId),
                1
            );
        } else {
            this.cartItemForm.options[optionId].push(valueId);

            this.cartItemForm = Object.assign(
                {},
                this.cartItemForm,
                this.cartItemForm.options
            );

            this.errors.clear(`options.${optionId}`);
        }
    },
});
