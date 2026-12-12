import Errors from "../../components/Errors";

Alpine.data("Contact", (): any => ({
    sendingMessage: false,
    form: {},
    errors: new Errors(),

    sendMessage(form: HTMLFormElement) {
        this.sendingMessage = true;

        axios
            .post("/contact", {
                ...Object.fromEntries(new FormData(form)),
                ...this.form,
            })
            .then(({ data }) => {
                this.form = {};
                this.errors.reset();
                notify(data.message);
            })
            .catch(({ response }) => {
                if (response.status === 422) {
                    this.errors.record(response.data.errors);

                    return;
                }

                notify(response.data.message);
            })
            .finally(() => {
                this.sendingMessage = false;

                if (window.grecaptcha) {
                    grecaptcha.reset();
                }
            });
    },
}));
