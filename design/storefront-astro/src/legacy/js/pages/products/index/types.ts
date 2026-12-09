export type PriceRange = {
    min: number;
    max: number;
};

export type ProductIndexMixin = ThisType<any> & Record<string, unknown>;
