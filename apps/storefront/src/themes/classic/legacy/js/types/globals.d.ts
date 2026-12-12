declare const Stripe: any;
declare const PaystackPop: any;
declare const FlutterwaveCheckout: any;
declare const MercadoPago: any;
declare const grecaptcha: any;
declare const Alpine: any;
declare const FleetCart: any;
declare const notify: any;
declare const trans: any;
declare const formatCurrency: any;
declare const digits: (value: number | string) => string;

interface Window {
    paypal: any;
    Paytm: any;
    Razorpay: any;
    grecaptcha: any;
    Alpine: any;
    FleetCart: any;
    notify: any;
    trans: any;
    formatCurrency: any;
    digits: (value: number | string) => string;
}

declare module "@alpinejs/collapse";
declare module "toastify-js";
declare module "drift-zoom";
