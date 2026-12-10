import type { Address, DefaultAddress, GatewayData } from "../../../types/models";

export type AddressType = "billing" | "shipping";

export type CheckoutProps = {
    customerEmail: string | null;
    customerPhone: string | null;
    addresses: Record<string, Address>;
    defaultAddress: Partial<DefaultAddress>;
    gateways: Record<string, GatewayData>;
};

export type CheckoutPart = ThisType<any> & Record<string, unknown>;
