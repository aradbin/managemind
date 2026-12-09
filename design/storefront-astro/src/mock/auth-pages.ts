// The auth pages' server side: the guest middleware, the flashed messages,
// errors and input, and the forms (src/mock/web.ts).

import { resetCodeIsValid } from "./web";
import { currentUser, flash } from "./session";
import { applyOldInput, renderAuthNotification, renderFieldErrors } from "./flash";
import { route } from "../lib/route";
import { trans } from "../lib/trans";

// RedirectIfAuthenticated: a signed-in customer goes to their account.
if (currentUser()) {
    window.location.replace(route("account.dashboard.index"));
}

// ResetPasswordController::showResetPasswordView(): an unknown link goes back.
if (document.querySelector(`form[action$="${route("reset.complete.post")}"]`) && !resetCodeIsValid()) {
    flash({ error: trans("user::messages.users.invalid_reset_code") });
    window.location.replace(route("reset"));
}

renderAuthNotification();
renderFieldErrors();
applyOldInput();

// Social login needs the store's OAuth apps and a server.
document.querySelectorAll<HTMLAnchorElement>(`a[href^="${route("login")}/"]`).forEach((link) => {
    link.addEventListener("click", (event) => {
        event.preventDefault();
        window.alert("This is a static demo: signing in with Google or Facebook needs the store's server.");
    });
});
