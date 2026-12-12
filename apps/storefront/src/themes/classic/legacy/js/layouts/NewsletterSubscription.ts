Alpine.data("NewsletterSubscription", (): any => ({
    email: "",
    subscribing: false,
    subscribed: false,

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
            })
            .catch((error) => {
                if (error.response.status === 422) {
                    this.$refs.form.elements[0].focus();
                    notify(error.response.data.errors.email[0]);

                    return;
                }

                notify(error.response.data.message);
            })
            .finally(() => {
                this.subscribing = false;
            });
    },
}));
