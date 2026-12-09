import type { AddressType, CheckoutPart } from "./types";

const ADDRESS_TYPES: AddressType[] = ["billing", "shipping"];

// Unique id per states request. A response is applied only to the address type that still
// holds its id: a newer request for that type drops it, and swapping billing/shipping moves it.
let lastStatesRequest = 0;

export default (): CheckoutPart => ({
    differentBilling: false,

    states: {
        billing: {},
        shipping: {},
    },

    statesRequest: {
        billing: 0,
        shipping: 0,
    },

    // True while a selected saved address is still loading its state list.
    addressLoading: {
        billing: false,
        shipping: false,
    },

    statesFailed: {
        billing: false,
        shipping: false,
    },

    get deliveryType() {
        return this.differentBilling ? "shipping" : "billing";
    },

    get hasAddress() {
        return Object.keys(this.addresses).length !== 0;
    },

    hasStates(type: AddressType) {
        return Object.keys(this.states[type]).length !== 0;
    },

    savedAddressValue(type: AddressType) {
        return this.form[`new_${type}_address`]
            ? "new"
            : this.form[`${type}_address_id`];
    },

    resetAddress(type: AddressType) {
        const addressId = this.defaultAddress.address_id;

        if (addressId && this.addresses[addressId]) {
            this.selectSavedAddress(type, addressId);

            return;
        }

        this.selectSavedAddress(type, "new");
    },

    selectSavedAddress(type: AddressType, value: string | number) {
        this.resetAddressErrors(type);

        if (value === "new") {
            this.form[`${type}_address_id`] = null;
            this.form[`new_${type}_address`] = true;
            this.form[type] = {};
            this.states[type] = {};
            this.cancelStatesRequest(type);

            return;
        }

        const address = this.addresses[value];

        this.form[`${type}_address_id`] = address.id;
        this.form[`new_${type}_address`] = false;
        this.form[type] = { ...address };
        this.loadStates(type, address.country, address.state, true);
    },

    toggleDifferentBilling(value: boolean) {
        if (value === this.differentBilling) {
            return;
        }

        this.swapAddressTypes();
        this.differentBilling = value;
        this.form.ship_to_a_different_address = value;

        if (value) {
            this.resetAddress("billing");
        } else {
            this.form.shipping = {};
            this.form.shipping_address_id = null;
            this.form.new_shipping_address = false;
            this.states.shipping = {};
            this.cancelStatesRequest("shipping");
        }

        this.resetAddressErrors("billing");
        this.resetAddressErrors("shipping");
        this.addTaxes();
    },

    swapAddressTypes() {
        [this.form.billing, this.form.shipping] = [this.form.shipping, this.form.billing];
        [this.states.billing, this.states.shipping] = [this.states.shipping, this.states.billing];

        [this.form.billing_address_id, this.form.shipping_address_id] = [
            this.form.shipping_address_id,
            this.form.billing_address_id,
        ];

        [this.form.new_billing_address, this.form.new_shipping_address] = [
            this.form.new_shipping_address,
            this.form.new_billing_address,
        ];

        // A pending states request follows its address to the other type.
        [this.statesRequest.billing, this.statesRequest.shipping] = [this.statesRequest.shipping, this.statesRequest.billing];
        [this.addressLoading.billing, this.addressLoading.shipping] = [this.addressLoading.shipping, this.addressLoading.billing];
        [this.statesFailed.billing, this.statesFailed.shipping] = [this.statesFailed.shipping, this.statesFailed.billing];
    },

    resetAddressErrors(type: AddressType) {
        Object.keys(this.errors.errors).forEach((key) => {
            if (key.startsWith(`${type}.`)) {
                this.errors.clear(key);
            }
        });
    },

    changeCountry(type: AddressType, country: string) {
        this.form[type].country = country;
        this.loadStates(type, country);
    },

    cancelStatesRequest(type: AddressType) {
        this.statesRequest[type] = ++lastStatesRequest;
        this.addressLoading[type] = false;
        this.statesFailed[type] = false;
    },

    loadStates(type: AddressType, country: string, state = "", showLoader = false) {
        this.cancelStatesRequest(type);

        if (!country) {
            this.states[type] = {};
            this.form[type].state = "";

            return;
        }

        const request = this.statesRequest[type];
        const currentType = (): AddressType | undefined =>
            ADDRESS_TYPES.find((addressType) => this.statesRequest[addressType] === request);

        this.addressLoading[type] = showLoader;

        axios
            .get(`/countries/${country}/states`)
            .then((response) => {
                const target = currentType();

                if (target) {
                    this.states[target] = response.data;
                    this.form[target].state = state;
                }
            })
            .catch(() => {
                const target = currentType();

                // Fall back to the free-text state field, keeping the saved value.
                if (target) {
                    this.states[target] = {};
                    this.form[target].state = state;
                    this.statesFailed[target] = true;
                }
            })
            .finally(() => {
                const target = currentType();

                if (target) {
                    this.addressLoading[target] = false;
                }
            });
    },
});
