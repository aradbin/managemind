import md5 from "blueimp-md5";
import { localizedUrl } from "../../../../functions";
import type { ProductShowMixin } from "../types";

export default (): ProductShowMixin => ({
    activeVariationValues: {},

    variationImagePath: null,

    get hasAnyVariationImage() {
        return this.variationImagePath !== null;
    },

    get hasAnyVariant() {
        return this.product.variant !== null;
    },

    isVariationValueEnabled(variationUid: string, variationIndex: number, valueUid: string) {
        if (variationIndex === 0) {
            return this.doesVariantExist(valueUid);
        }

        if (
            variationIndex > 0 &&
            variationIndex < this.product.variations.length - 1
        ) {
            return this.doesVariantExist(valueUid);
        }

        if (variationIndex === this.product.variations.length - 1) {
            const variations = this.cartItemForm.variations;

            const valueUids = Object.values(variations).filter(
                (uid) => uid !== variations[variationUid]
            );

            valueUids.push(valueUid);

            return this.doesVariantExist(valueUids.sort().join("."));
        }
    },

    setActiveVariationsValue() {
        if (!this.hasAnyVariant) return;

        this.item.uids.split(".").forEach((uid) => {
            this.product.variations.some((variation) => {
                const value = variation.values.find(
                    (value) => value.uid === uid
                );

                if (value !== undefined) {
                    this.activeVariationValues[variation.uid] = value.label;
                    this.cartItemForm.variations[variation.uid] = uid;

                    return true;
                }
            });
        });
    },

    setActiveVariationValueLabel(variationIndex: number) {
        this.variationImagePath = null;

        const variation = this.product.variations[variationIndex];

        const value = variation.values.find(
            (value) =>
                value.uid === this.cartItemForm.variations[variation.uid]
        );

        this.activeVariationValues[variation.uid] = value.label;
    },

    setVariationValueLabel(variationIndex: number, valueIndex: number) {
        const variation = this.product.variations[variationIndex];
        const value = variation.values[valueIndex];

        if (
            !this.isMobileDevice() &&
            variation.type === "image" &&
            !this.isActiveVariationValue(variation.uid, value.uid)
        ) {
            this.variationImagePath = value.image.path;
        }

        this.activeVariationValues[variation.uid] = value.label;
    },

    isActiveVariationValue(variationUid: string, valueUid: string) {
        if (!this.cartItemForm.variations.hasOwnProperty(variationUid)) {
            return false;
        }

        return this.cartItemForm.variations[variationUid] === valueUid;
    },

    syncVariationValue(variationUid: string, variationIndex: number, valueUid: string, valueIndex: number) {
        if (!this.isActiveVariationValue(variationUid, valueUid)) {
            this.cartItemForm.variations[variationUid] = valueUid;
            this.setVariationValueLabel(variationIndex, valueIndex);
            this.updateVariantDetails();
        }
    },

    doesVariantExist(uid: string) {
        return this.product.variants.some(({ uids }) => uids.includes(uid));
    },

    setVariant() {
        const selectedUids = Object.values(this.cartItemForm.variations)
            .sort()
            .join(".");

        const variant = this.product.variants.find(
            (variant) => variant.uids === selectedUids
        );

        if (variant !== undefined) {
            this.item = { ...variant };
            this.reduceToMaxQuantity();

            return;
        }

        const uid = md5(
            Object.values(this.cartItemForm.variations).sort().join(".")
        );

        this.item = {
            uid,
            media: [],
            base_image: [],
        };

        this.cartItemForm.quantity = 1;
    },

    setVariantSlug() {
        const url = localizedUrl(
            `/products/${this.product.slug}?variant=${this.item.uid}`
        );

        window.history.replaceState({}, "", url);
    },

    updateVariantDetails() {
        this.setVariant();
        this.setVariantSlug();
        this.updateGallerySlider();
    },
});
