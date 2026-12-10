// Port of Blade's @class / $attributes->class(): joins the classes whose
// condition holds, default classes first, then the caller's class attribute.

type ClassValue = string | null | undefined | false | Record<string, unknown> | ClassValue[];

export function cx(...values: ClassValue[]): string {
    const classes: string[] = [];

    for (const value of values) {
        if (!value) continue;

        if (typeof value === "string") {
            classes.push(value);
        } else if (Array.isArray(value)) {
            const joined = cx(...value);

            if (joined) classes.push(joined);
        } else {
            for (const [name, condition] of Object.entries(value)) {
                if (condition) classes.push(name);
            }
        }
    }

    return classes.join(" ");
}
