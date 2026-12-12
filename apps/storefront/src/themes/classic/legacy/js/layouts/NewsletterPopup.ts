Alpine.data("NewsletterPopup", (): any => ({
    open: false,
    email: "",
    subscribing: false,
    subscribed: false,
    error: "",

    init() {
        this.$watch("email", () => {
            this.error = "";
        });

        this.$watch("open", (open: boolean) => {
            document.body.classList.toggle("overflow-hidden", open);
        });

        this.showNewsletterPopup();
    },

    showNewsletterPopup() {
        setTimeout(() => {
            this.open = true;
        }, 8000);
    },

    close() {
        this.open = false;
    },

    disableNewsletterPopup() {
        this.close();
        axios.delete("/storefront/newsletter-popup");
    },

    subscribe() {
        if (this.subscribing || this.subscribed) {
            return;
        }

        this.subscribing = true;
        (document.activeElement as HTMLElement | null)?.blur();

        axios
            .post("/subscribers", {
                email: this.email,
            })
            .then(({ data }) => {
                this.email = "";
                this.subscribed = true;
                notify(data.message);
                // Subscribed: close it and stop it reopening on later pages.
                this.disableNewsletterPopup();
            })
            .catch((error) => {
                if (error.response.status === 422) {
                    this.error = error.response.data.errors.email[0];
                    this.$refs.form.elements[0].focus();

                    return;
                }

                this.error = error.response.data.message;
            })
            .finally(() => {
                this.subscribing = false;
            });
    },
}));
