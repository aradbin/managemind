import Toastify from "toastify-js";

export function notify(message?: string, options: object = {}) {
    Toastify({
        text: message || trans("storefront::storefront.something_went_wrong"),
        duration: 3000,
        close: true,
        gravity: window.innerWidth > 991 ? "bottom" : "top",
        position: window.FleetCart.rtl ? "left" : "right",
        stopOnFocus: true,
        ...options,
    }).showToast();
}
