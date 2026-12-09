import { compose } from "../../../../functions";
import authorizenet from "./authorizenet";
import flutterwave from "./flutterwave";
import mercadopago from "./mercadopago";
import payfast from "./payfast";
import paypal from "./paypal";
import paystack from "./paystack";
import paytm from "./paytm";
import razorpay from "./razorpay";
import stripe from "./stripe";

export default () =>
    compose(
        stripe(),
        paypal(),
        paytm(),
        razorpay(),
        paystack(),
        authorizenet(),
        flutterwave(),
        mercadopago(),
        payfast()
    );
