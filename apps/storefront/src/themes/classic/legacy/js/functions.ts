export function trans(langKey: string, replace: Record<string, string | number> = {}) {
    let line = window.FleetCart.langs[langKey];

    for (const key in replace) {
        line = line.replace(`:${key}`, String(replace[key]));
    }

    return line;
}

export function localizedUrl(path: string) {
    return `${FleetCart.baseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

export function formatCurrency(amount: number) {
    return new Intl.NumberFormat(FleetCart.locale.replace("_", "-"), {
        ...(FleetCart.locale === "ar" && {
            numberingSystem: "arab",
        }),
        style: "currency",
        currency: FleetCart.currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(amount);
}

export function compose(...parts: object[]) {
    return parts.reduce<object>(
        (target, part) => Object.defineProperties(target, Object.getOwnPropertyDescriptors(part)),
        {}
    );
}

export function setTabReminder() {
    const originalTitle = document.title;
    let timeoutId: ReturnType<typeof setTimeout>;

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            timeoutId = setTimeout(() => {
                document.title = trans("storefront::checkout.remember_about_your_order");
            }, 1000);
        } else {
            clearTimeout(timeoutId);
            document.title = originalTitle;
        }
    });
}

export function generateUid() {
    const timestamp = Math.floor(Math.random() * Date.now()).toString(36);
    const randomPart = Math.random().toString(36).substring(2, 8);

    return (timestamp + randomPart).substring(0, 12);
}
