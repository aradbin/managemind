import type { CheckoutPart } from "./types";

const gatewayLogos: Record<string, string[]> = {
    stripe: ["stripe"],
    paypal: ["paypal"],
    paytm: ["paytm"],
    razorpay: ["razorpay"],
    authorizenet: ["authorizenet"],
    mercadopago: ["mercadopago"],
    payfast: ["payfast"],
    sslcommerz: ["sslcommerz"],
    nagad: ["nagad"],
    bkash: ["bkash"],
    paystack: ["paystack"],
    instamojo: ["instamojo"],
    iyzico: ["iyzico"],
    flutterwave: ["flutterwave"],
    cod: ["cod"],
    bank_transfer: ["bank-transfer"],
    check_payment: ["check-payment"],
};

const instructionGateways = ["bank_transfer", "check_payment"];

export default (): CheckoutPart => ({
    get hasNoPaymentMethod() {
        return Object.keys(this.gateways).length === 0;
    },

    get firstPaymentMethod() {
        return Object.keys(this.gateways)[0];
    },

    get shouldShowPaymentInstructions() {
        return instructionGateways.includes(this.form.payment_method);
    },

    get paymentInstructions() {
        if (this.shouldShowPaymentInstructions) {
            return this.gateways[this.form.payment_method].instructions;
        }
    },

    gatewayLogos(name: string) {
        return (gatewayLogos[name] ?? []).map(
            (logo) => `${window.location.origin}/build/assets/payment-${logo}.svg`
        );
    },

    hasPaymentDetails(name: string) {
        return (
            Boolean(this.gateways[name]?.description) ||
            instructionGateways.includes(name) ||
            (name === "stripe" &&
                FleetCart.stripeEnabled &&
                FleetCart.stripeIntegrationType === "embedded_form")
        );
    },

    changePaymentMethod(paymentMethod: string) {
        this.form.payment_method = paymentMethod;
    },
});
