import { compose, localizedUrl } from "../../../functions";
import Errors from "../../../components/Errors";
import "../../../components/Countdown";
import "../../../components/ProductRating";
import "../../../components/Pagination";
import "../../../components/ProductCard";
import "./GalleryParallax";
import description from "./mixins/description";
import gallery from "./mixins/gallery";
import options from "./mixins/options";
import pricing from "./mixins/pricing";
import reviews from "./mixins/reviews";
import stock from "./mixins/stock";
import variations from "./mixins/variations";
import type { ProductShowMixin, ProductProps } from "./types";

Alpine.data(
    "ProductShow",
    (props: ProductProps): any =>
        compose(
            <ProductShowMixin>{
                product: props.product,
                item: props.variant || props.product,
                cartItemForm: {
                    product_id: props.product.id,
                    quantity: 1,
                    variations: {},
                    options: {},
                },
                errors: new Errors(),

                get productName() {
                    return this.product.name;
                },

                get isActiveItem() {
                    return this.item.is_active === true;
                },

                get productUrl() {
                    let url = localizedUrl(`/products/${this.product.slug}`);

                    if (this.hasAnyVariant) {
                        url += `?variant=${this.item.uid}`;
                    }

                    return url;
                },

                get canNativeShare() {
                    return typeof navigator.share === "function";
                },

                get inWishlist() {
                    return this.$store.wishlist.inWishlist(this.product.id);
                },

                get inCompareList() {
                    return this.$store.compare.inCompareList(this.product.id);
                },

                syncWishlist() {
                    this.$store.wishlist.syncWishlist(this.product.id);
                },

                syncCompareList() {
                    this.$store.compare.syncCompareList(this.product.id);
                },

                shareProduct() {
                    navigator
                        .share({
                            title: this.productName,
                            url: new URL(this.productUrl, window.location.origin).href,
                        })
                        .catch(() => {});
                },

                isMobileDevice() {
                    return window.matchMedia("only screen and (max-width: 992px)")
                        .matches;
                },

                init() {
                    this.$watch("cartItemForm.options", () => {
                        this.productPriceWithOptionsPrice();
                    });

                    this.initGallery();
                    this.fetchReviews();
                    this.initGalleryPreviewZoom();
                    this.setActiveVariationsValue();
                    this.setDescriptionContentHeight();
                },
            },
            pricing(props),
            stock(),
            variations(),
            options(),
            description(),
            reviews(props),
            gallery()
        )
);
