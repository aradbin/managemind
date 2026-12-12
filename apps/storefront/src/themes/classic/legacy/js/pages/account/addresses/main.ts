import Errors from "../../../components/Errors";
import type { Address, DefaultAddress } from "../../../types/models";

Alpine.data(
    "Addresses",
    ({
        initialAddresses,
        initialDefaultAddress,
        countries,
    }: {
        initialAddresses: Record<string, Address>;
        initialDefaultAddress: DefaultAddress;
        countries: Record<string, string>;
    }): any => ({
        addresses: initialAddresses,
        defaultAddress: initialDefaultAddress,
        countries,
        formOpen: false,
        editing: false,
        loading: false,
        deleting: null as Address | null,
        deleteLoading: false,
        form: { state: "" },
        states: {},
        errors: new Errors(),

        get firstCountry() {
            return Object.keys(this.countries)[0];
        },

        get hasAddress() {
            return Object.keys(this.addresses).length !== 0;
        },

        get hasNoStates() {
            return Object.keys(this.states).length === 0;
        },

        init() {
            this.changeCountry(this.firstCountry);
        },

        changeDefaultAddress(address: Address) {
            if (this.defaultAddress.address_id === address.id) return;

            this.defaultAddress.address_id = address.id;

            axios
                .put("/account/default-address", {
                    address_id: address.id,
                })
                .then((response) => {
                    notify(response.data.message);
                })
                .catch((error) => {
                    notify(error.response.data.message);
                });
        },

        changeCountry(country: string) {
            this.form.country = country;
            this.form.state = "";
            this.fetchStates(country);
        },

        async fetchStates(country: string, callback?: () => void) {
            const response = await axios.get(`/countries/${country}/states`);

            this.states = response.data;

            if (callback) {
                callback();
            }
        },

        edit(address: Address) {
            this.errors.reset();
            this.formOpen = true;
            this.editing = true;

            this.$nextTick(() => {
                this.form = { ...address };

                this.fetchStates(address.country, () => {
                    this.form.state = "";

                    this.$nextTick(() => {
                        this.form.state = address.state;
                    });
                });
            });
        },

        askDelete(address: Address) {
            this.deleting = address;
        },

        closeDelete() {
            if (this.deleteLoading) return;

            this.deleting = null;
        },

        confirmDelete() {
            const address = this.deleting as Address;

            this.deleteLoading = true;

            axios
                .delete(`/account/addresses/${address.id}`)
                .then((response) => {
                    delete this.addresses[address.id];
                    this.deleting = null;
                    notify(response.data.message);
                })
                .catch((error) => {
                    notify(error.response.data.message);
                })
                .finally(() => {
                    this.deleteLoading = false;
                });
        },

        openNew() {
            this.editing = false;
            this.errors.reset();
            this.resetForm();
            this.formOpen = true;
        },

        cancel() {
            this.formOpen = false;
        },

        save() {
            this.loading = true;

            if (this.editing) {
                this.update();
            } else {
                this.create();
            }
        },

        update() {
            axios
                .put(`/account/addresses/${this.form.id}`, this.form)
                .then(({ data }) => {
                    this.formOpen = false;
                    this.addresses[this.form.id] = data.address;
                    notify(data.message);
                })
                .catch(({ response }) => {
                    if (response.status === 422) {
                        this.errors.record(response.data.errors);
                    }

                    notify(response.data.message);
                })
                .finally(() => {
                    this.loading = false;
                });
        },

        create() {
            axios
                .post("/account/addresses", this.form)
                .then(({ data }) => {
                    this.formOpen = false;

                    const address = { [data.address.id]: data.address };

                    this.addresses = {
                        ...this.addresses,
                        ...address,
                    };

                    notify(data.message);
                })
                .catch(({ response }) => {
                    if (response.status === 422) {
                        this.errors.record(response.data.errors);
                    }

                    notify(response.data.message);
                })
                .finally(() => {
                    this.loading = false;
                });
        },

        resetForm() {
            this.form = { state: "" };
            this.changeCountry(this.firstCountry);
        },
    })
);
