// The forms that Laravel handles with a full page load (login, register,
// password reset, logout, profile): their submission is answered here, like
// the server would, with a redirect and flashed session data.
//
// The storefront submits these forms with form.submit() as well as with
// submit buttons, so both are caught.

import { route } from "../lib/route";
import { trans } from "../lib/trans";
import { type Flash, createUser, currentUser, findUserByEmail, flash, login, logout, pullIntendedUrl, updateUser, users } from "./session";
import { ValidationError, unique, validate } from "./validation";
import { load, save } from "./store";

type Input = Record<string, string>;
type Response = { redirect: string; flash?: Flash };
type Handler = (input: Input, params: string[]) => Response;

const handlers: { method: string; pattern: RegExp; handler: Handler }[] = [];

function post(path: string, handler: Handler, method = "POST"): void {
    const pattern = new RegExp(`^${path.replace(/\{[^}]+\}/g, "([^/]+)")}/?$`);

    handlers.push({ method, pattern, handler });
}

/** back(): the page the form was on. */
const back = () => window.location.pathname + window.location.search;

const withoutPasswords = (input: Input) =>
    Object.fromEntries(Object.entries(input).filter(([key]) => !key.includes("password") && key !== "_token" && key !== "_method"));

/* ----------------------------------------------------------------------------
 | LoginController
 * ------------------------------------------------------------------------- */

post(route("login.post"), (input) => {
    validate(input, { email: ["required", "email", "max:191"], password: ["required"] }, "user::attributes.users");

    const user = findUserByEmail(input.email);

    if (!user || user.password !== input.password) {
        return { redirect: back(), flash: { error: trans("user::messages.users.invalid_credentials"), old: withoutPasswords(input) } };
    }

    login(user);

    return { redirect: pullIntendedUrl(route("account.dashboard.index")) };
});

post(route("logout"), () => {
    logout();

    return { redirect: route("login") };
});

/* ----------------------------------------------------------------------------
 | RegisterController (customer_email_verification is off, as on the demo)
 * ------------------------------------------------------------------------- */

post(route("register.post"), (input) => {
    validate(
        input,
        {
            first_name: ["required", "max:191"],
            last_name: ["required", "max:191"],
            email: ["required", "email", "max:191", unique((email) => Boolean(findUserByEmail(email)))],
            phone: ["required", "max:191"],
            password: ["required", "max:191", "confirmed", "min:6"],
            privacy_policy: ["accepted"],
        },
        "user::attributes.users",
    );

    createUser({
        first_name: input.first_name,
        last_name: input.last_name,
        email: input.email,
        phone: input.phone,
        password: input.password,
    });

    return { redirect: route("login"), flash: { success: trans("user::messages.users.account_created") } };
});

/* ----------------------------------------------------------------------------
 | ResetPasswordController
 |
 | No email is sent: the reset link is written to the browser console.
 * ------------------------------------------------------------------------- */

post(route("reset.post"), (input) => {
    validate(input, { email: ["required", "email", "max:191"] }, "user::attributes.users");

    const user = findUserByEmail(input.email);

    if (user) {
        const code = crypto.randomUUID().replaceAll("-", "");

        save("reminders", { ...load<Record<string, string>>("reminders", {}), [user.email]: code });

        console.info(`[FleetCart demo] Password reset link for ${user.email}: ${new URL(route("reset.complete", { email: user.email, code }), window.location.origin).href}`);
    }

    return { redirect: back(), flash: { success: trans("user::messages.users.check_email_to_reset_password") } };
});

post(route("reset.complete.post"), (input) => {
    const params = new URLSearchParams(window.location.search);
    const email = params.get("email") ?? "";
    const code = params.get("code") ?? "";

    validate(
        input,
        { new_password: ["required", "confirmed", "min:6"], new_password_confirmation: ["required"] },
        "user::attributes.users",
    );

    const user = findUserByEmail(email);
    const reminders = load<Record<string, string>>("reminders", {});

    if (!user || reminders[user.email] !== code) {
        return { redirect: back(), flash: { error: trans("user::messages.users.invalid_reset_code") } };
    }

    delete reminders[user.email];
    save("reminders", reminders);
    updateUser(user.id, { password: input.new_password });

    return { redirect: route("login"), flash: { success: trans("user::messages.users.password_has_been_reset") } };
});

/** showResetPasswordView(): an unknown user or code goes back to the reset page. */
export function resetCodeIsValid(): boolean {
    const params = new URLSearchParams(window.location.search);
    const user = findUserByEmail(params.get("email") ?? "");

    return Boolean(user) && load<Record<string, string>>("reminders", {})[user!.email] === params.get("code");
}

/* ----------------------------------------------------------------------------
 | AccountProfileController
 * ------------------------------------------------------------------------- */

post(
    route("account.profile.update"),
    (input) => {
        const user = currentUser();

        if (!user) {
            return { redirect: route("login") };
        }

        validate(
            input,
            {
                email: ["required", "email", "max:191", unique((email) => users().some((entry) => entry.id !== user.id && entry.email.toLowerCase() === email.toLowerCase()))],
                phone: ["required", "max:191"],
                first_name: ["required", "max:191"],
                last_name: ["required", "max:191"],
                ...(input.password ? { password: ["confirmed", "min:6"] } : {}),
            },
            "user::attributes.users",
        );

        updateUser(user.id, {
            email: input.email,
            phone: input.phone,
            first_name: input.first_name,
            last_name: input.last_name,
            ...(input.password ? { password: input.password } : {}),
        });

        return { redirect: back(), flash: { success: trans("account::messages.profile_updated") } };
    },
    "PUT",
);

/* ----------------------------------------------------------------------------
 | Submitting
 * ------------------------------------------------------------------------- */

function handle(form: HTMLFormElement): boolean {
    const data = new FormData(form);
    const method = String(data.get("_method") ?? form.getAttribute("method") ?? "GET").toUpperCase();
    const path = new URL(form.action, window.location.href).pathname;
    const entry = handlers.find((candidate) => candidate.method === method && candidate.pattern.test(path));

    if (!entry) {
        return false;
    }

    // Like PHP, the last of several same-named inputs wins (hidden "0" + checkbox).
    const input: Input = {};

    for (const [key, value] of data) {
        input[key] = String(value);
    }

    let response: Response;

    try {
        response = entry.handler(input, path.match(entry.pattern)!.slice(1));
    } catch (error) {
        if (!(error instanceof ValidationError)) {
            throw error;
        }

        response = { redirect: back(), flash: { errors: error.errors, old: withoutPasswords(input) } };
    }

    flash(response.flash ?? {});

    // A short wait, as for a server round trip, so the button's loader shows.
    window.setTimeout(() => window.location.assign(response.redirect), 300);

    return true;
}

const nativeSubmit = HTMLFormElement.prototype.submit;

HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
    if (!handle(this)) {
        nativeSubmit.call(this);
    }
};

document.addEventListener("submit", (event) => {
    const form = event.target as HTMLFormElement;

    if (!event.defaultPrevented && handle(form)) {
        event.preventDefault();
    }
});
