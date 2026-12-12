import Errors from "../../../components/Errors";
import { compose, setTabReminder } from "../../../functions";
import "../../../components/CartItem";
import addresses from "./addresses";
import cart from "./cart";
import gateways from "./gateways";
import order from "./order";
import payment from "./payment";
import type { CheckoutPart, CheckoutProps } from "./types";

const taxFields = ["city", "zip", "state"];

Alpine.data(
    "Checkout",
    (props: CheckoutProps): any =>
        compose(
            {
                addresses: props.addresses,
                defaultAddress: props.defaultAddress,
                gateways: props.gateways,
                form: {
                    customer_email: props.customerEmail,
                    customer_phone: props.customerPhone,
                    billing: {},
                    shipping: {},
                    billing_address_id: null,
                    shipping_address_id: null,
                    new_billing_address: false,
                    new_shipping_address: false,
                    ship_to_a_different_address: false,
                    terms_and_conditions: true,
                },
                summaryOpen: false,
                errors: new Errors(),

                init() {
                    Alpine.effect(() => {
                        if (this.cartFetched) {
                            this.hideSkeleton();

                            if (!this.gateways[this.form.payment_method]) {
                                this.changePaymentMethod(this.firstPaymentMethod);
                            }

                            if (this.cart.shippingMethodName) {
                                this.changeShippingMethod(this.cart.shippingMethodName);
                            } else {
                                this.updateShippingMethod(this.firstShippingMethod);
                            }

                            if (
                                FleetCart.stripeEnabled &&
                                FleetCart.stripeIntegrationType === "embedded_form"
                            ) {
                                this.renderStripeElements();
                            }
                        }
                    });

                    ["billing", "shipping"].forEach((type) => {
                        taxFields.forEach((field) => {
                            this.$watch(`form.${type}.${field}`, (value) => {
                                if (value) {
                                    this.addTaxes();
                                }
                            });
                        });
                    });

                    this.$watch("form.payment_method", (paymentMethod: string) => {
                        if (paymentMethod === "paypal") {
                            this.$nextTick(() => this.renderPayPalButton());
                        }
                    });

                    this.resetAddress("billing");
                    setTabReminder();
                },
            } satisfies CheckoutPart,
            addresses(),
            cart(),
            payment(),
            order(),
            gateways()
        )
);
