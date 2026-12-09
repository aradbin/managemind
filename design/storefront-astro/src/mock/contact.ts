// The contact form (ContactController::store). No message is sent.

import { HttpError, on } from "./api";
import { ValidationError, validate } from "./validation";
import { trans } from "../lib/trans";

on("POST", "contact", (_, params, body) => {
    const input = { ...params, ...body };

    try {
        // ContactRequest (reCAPTCHA is off in this build).
        validate(
            input,
            { email: ["required", "email", "max:191"], subject: ["required", "max:191"], message: ["required", "max:65535"] },
            "contact::attributes",
        );
    } catch (error) {
        if (error instanceof ValidationError) {
            throw new HttpError(422, { message: "The given data was invalid", errors: error.errors });
        }

        throw error;
    }

    console.info("[mock] Contact message (not sent):", { email: input.email, subject: input.subject, message: input.message });

    return { message: trans("contact::messages.your_message_has_been_sent") };
});
