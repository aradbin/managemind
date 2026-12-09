// A port of the few Laravel validation rules the storefront's forms use, with
// FleetCart's messages (core::validation) and attribute names (each request's
// $availableAttributes, lowercased; other fields get their name with spaces).

import { trans } from "../lib/trans";

type Input = Record<string, unknown>;
type Rule = string | ((value: unknown, input: Input) => string | null);

const blank = (value: unknown) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");
const EMAIL = /^[^\s@]+@[^\s@]+$/;

export class ValidationError extends Error {
    constructor(public errors: Record<string, string[]>) {
        super("The given data was invalid");
    }
}

/**
 * Runs the rules, field by field and rule by rule, stopping a field at its
 * first failure (as each rule's message is the only one the forms show).
 * Throws a ValidationError with every failing field's message.
 */
export function validate(input: Input, rules: Record<string, Rule[]>, attributesKey = ""): void {
    const names: Record<string, string> = attributesKey ? trans(attributesKey) : {};
    const attribute = (field: string) => (typeof names === "object" && names[field] ? names[field] : field.replaceAll("_", " ")).toLowerCase();
    const errors: Record<string, string[]> = {};

    for (const [field, fieldRules] of Object.entries(rules)) {
        const value = input[field];

        // Laravel skips every rule but "required"/"accepted" for an empty value.
        for (const rule of fieldRules) {
            const message = typeof rule === "function" ? rule(value, input) : check(rule, value, input, field);

            if (message) {
                (errors[field] ??= []).push(message.replaceAll(":attribute", attribute(field)));
                break;
            }
        }
    }

    if (Object.keys(errors).length > 0) {
        throw new ValidationError(errors);
    }
}

function check(rule: string, value: unknown, input: Input, field: string): string | null {
    const [name, parameter] = rule.split(":");
    const message = (key: string, replace: Record<string, string | number> = {}) => trans(`core::validation.${key}`, replace) as string;

    if (name === "required") {
        return blank(value) ? message("required") : null;
    }

    if (name === "accepted") {
        return ["1", "yes", "on", "true", 1, true].includes(value as string) ? null : message("accepted");
    }

    if (blank(value)) {
        return null;
    }

    const text = String(value);

    switch (name) {
        case "email":
            return EMAIL.test(text) ? null : message("email");
        case "max":
            return text.length > Number(parameter) ? message("max.string", { max: parameter }) : null;
        case "min":
            return text.length < Number(parameter) ? message("min.string", { min: parameter }) : null;
        case "integer":
            return /^-?\d+$/.test(text) ? null : message("integer");
        case "between": {
            const [min, max] = parameter.split(",").map(Number);

            return Number(text) < min || Number(text) > max ? message("between.numeric", { min, max }) : null;
        }
        case "confirmed":
            return input[`${field}_confirmation`] === value ? null : message("confirmed");
        default:
            throw new Error(`Unknown validation rule [${rule}].`);
    }
}

/** Rule::unique(): fails when the callback finds the value taken. */
export const unique = (taken: (value: string) => boolean): Rule => (value) =>
    !blank(value) && taken(String(value)) ? trans("core::validation.unique") : null;
