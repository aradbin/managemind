import type { CheckoutPart } from "../types";

const SUPPORTED_LOCALES: Record<string, string> = {
    en_US: "en-US",
    es_AR: "es-AR",
    es_CL: "es-CL",
    es_CO: "es-CO",
    es_MX: "es-MX",
    es_VE: "es-VE",
    es_UY: "es-UY",
    es_PE: "es-PE",
    pt_BR: "pt-BR",
};

export default (): CheckoutPart => ({
    confirmMercadoPagoPayment(mercadoPagoOrder: {
        publicKey: string;
        currentLocale: string;
        preferenceId: string;
    }) {
        this.placingOrder = false;

        const mercadoPago = new MercadoPago(mercadoPagoOrder.publicKey, {
            locale: SUPPORTED_LOCALES[mercadoPagoOrder.currentLocale] || "en-US",
        });

        mercadoPago.checkout({
            preference: {
                id: mercadoPagoOrder.preferenceId,
            },
            autoOpen: true,
        });
    },
});
