Alpine.data("CookieBar", (): any => ({
    show: false,

    init() {
        setTimeout(() => {
            this.show = true;
        }, 1000);
    },

    decline() {
        this.show = false;
        axios.delete("/storefront/cookie-bar", { params: { choice: "denied" } });
    },

    accept() {
        this.show = false;
        axios.delete("/storefront/cookie-bar", { params: { choice: "granted" } });
    },
}));
