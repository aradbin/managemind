export interface Money {
    amount: number;
    formatted: string;
    currency: string;
    inCurrentCurrency: { amount: number; formatted: string; currency: string };
}

// Media/File accessor. Serializes as an empty array `[]` (not `{}`) when absent,
// so `.length` checks work at runtime even though the populated shape is an object.
export interface FleetCartFile {
    id?: number;
    filename?: string;
    path?: string;
    length?: number;
    /** Our media files at each width (the bridge's fleetFile). */
    srcset?: string;
}

export interface Paginated<T> {
    current_page: number;
    data: T[];
    first_page_url: string | null;
    from: number | null;
    last_page: number;
    last_page_url: string | null;
    links: Array<{ url: string | null; label: string; active: boolean }>;
    next_page_url: string | null;
    path: string;
    per_page: number;
    prev_page_url: string | null;
    to: number | null;
    total: number;
}

export interface VariationValue {
    id: number;
    uid: string;
    value: string;
    position: number;
    label: string;
    color: string;
    image: FleetCartFile;
}

export interface Variation {
    id: number;
    uid: string;
    type: string;
    is_global: boolean;
    position: number;
    name: string;
    values: VariationValue[];
}

export interface OptionValue {
    id: number;
    price: Money | number;
    price_type: "fixed" | "percent";
    position: number;
    option_id: number;
    label: string;
}

export interface Option {
    id: number;
    type: string;
    is_required: boolean;
    is_global: boolean;
    position: number;
    name: string;
    values: OptionValue[];
}

export interface ProductAttributeValue {
    id: number;
    position: number;
    value: string;
}

export interface ProductAttribute {
    id: number;
    attribute_id: number;
    product_id: number;
    name: string;
    attribute: {
        id: number;
        slug: string;
        is_filterable: boolean;
        name: string;
        attributeSet: { id: number; name: string };
    };
    values: ProductAttributeValue[];
}

export interface Category {
    id: number;
    slug: string;
    name: string;
    banner: FleetCartFile;
}

export interface Tag {
    id: number;
    slug: string;
    name: string;
}

export interface ProductVariant {
    id: number;
    uid: string;
    uids: string;
    product_id: number;
    name: string;
    price: Money;
    special_price: Money | null;
    special_price_type: string | null;
    special_price_start: string | null;
    special_price_end: string | null;
    selling_price: Money;
    sku: string | null;
    manage_stock: boolean | null;
    qty: number | null;
    in_stock: boolean | null;
    is_default: boolean;
    is_active: boolean;
    position: number | null;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
    base_image: FleetCartFile;
    additional_images: FleetCartFile[];
    media: FleetCartFile[];
    formatted_price: string;
    has_percentage_special_price: boolean;
    special_price_percent: number | null;
    does_manage_stock: boolean;
    is_in_stock: boolean;
    is_out_of_stock: boolean;
    files: FleetCartFile[];
}

export interface Review {
    id: number;
    reviewer_id: number | null;
    product_id: number;
    rating: number;
    reviewer_name: string;
    comment: string;
    is_approved: boolean;
    created_at: string;
    updated_at: string;
    rating_percent: number;
    status: string;
    created_at_formatted: string;
    product?: Product;
}

export interface Product {
    id: number;
    slug: string;
    price: Money;
    special_price: Money | null;
    special_price_type: "fixed" | "percent" | null;
    special_price_start: string | null;
    special_price_end: string | null;
    selling_price: Money;
    sku: string | null;
    manage_stock: number;
    qty: number | null;
    in_stock: number;
    viewed: number;
    is_virtual: boolean;
    is_active: boolean;
    new_from: string | null;
    new_to: string | null;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
    base_image: FleetCartFile;
    additional_images: FleetCartFile[];
    media: FleetCartFile[];
    formatted_price: string;
    formatted_price_range: string | null;
    has_percentage_special_price: boolean;
    special_price_percent: number | null;
    rating_percent: number | null;
    does_manage_stock: boolean;
    is_in_stock: boolean;
    is_out_of_stock: boolean;
    is_new: boolean;
    is_in_flash_sale?: boolean;
    variant: ProductVariant | null;
    name: string;
    description: string;
    short_description: string;
    variants: ProductVariant[];
    variations: Variation[];
    categories: Category[];
    tags: Tag[];
    options: Option[];
    attributes: ProductAttribute[];
    reviews: Review[];
    files: FleetCartFile[];
    options_count?: number;
    // present on flash-sale / featured-category product lists (pivot data)
    pivot?: { end_date: string; sold: number; qty: number; position?: number };
}

// Reduced shape returned by product-card/list endpoints (Product::forCard()) —
// only the fields actually read by ProductMixin/ProductCard/CartItem.
export type ProductCardData = Pick<
    Product,
    | "id"
    | "slug"
    | "name"
    | "variant"
    | "options_count"
    | "media"
    | "base_image"
    | "price"
    | "special_price"
    | "selling_price"
    | "formatted_price"
    | "has_percentage_special_price"
    | "is_in_stock"
    | "is_out_of_stock"
    | "does_manage_stock"
    | "is_new"
    | "is_in_flash_sale"
    | "attributes"
    | "pivot"
    | "rating_percent"
>;

export interface CartCouponData {
    code: string;
    value: Money;
    free_shipping: boolean;
}

export interface CartTax {
    name: string;
    amount: Money;
}

export interface CartItem {
    id: string;
    qty: number;
    product: Partial<Product>;
    variant: Partial<ProductVariant> | null;
    item: ProductVariant | Product;
    variations: Record<string, Variation>;
    options: Record<string, Option>;
    unitPrice: Money;
    total: Money;
}

export interface CartResponse {
    items: Record<string, CartItem>;
    quantity: number;
    availableShippingMethods: Record<string, unknown>;
    subTotal: Money;
    shippingMethodName: string | null;
    shippingCost: Money;
    coupon: Partial<CartCouponData>;
    taxes: CartTax[];
    total: Money;
}

export interface Address {
    id: number;
    customer_id: number;
    first_name: string;
    last_name: string;
    address_1: string;
    address_2: string | null;
    city: string;
    state: string;
    zip: string;
    country: string;
    created_at: string;
    updated_at: string;
    full_name: string;
    state_name: string;
    country_name: string;
}

export interface DefaultAddress {
    id: number;
    customer_id: number;
    address_id: number;
    address: Address;
    address1: string;
    address2: string;
    city: string;
    state: string;
    zip: string;
    country: string;
}

export interface GatewayData {
    label: string;
    description: string;
    instructions?: string;
}

export interface AttributeFilter {
    id: number;
    slug: string;
    is_filterable: boolean;
    name: string;
    values: Array<{ id: number; position: number; value: string }>;
}

export interface ProductIndexInitialData {
    initialQuery: string;
    initialBrandName: string;
    initialBrandBanner: string;
    initialBrandSlug: string;
    initialCategoryName: string;
    initialCategoryBanner: string;
    initialCategorySlug: string;
    initialTagName: string;
    initialTagSlug: string;
    initialAttribute: Record<string, string[]>;
    initialSort: string;
    initialPage: number;
    initialPerPage: number;
    initialViewMode: "grid" | "list";
    /** Ours: the In stock and On sale filters (theme-replacement-plan §7.1). */
    initialInStock: boolean;
    initialOnSale: boolean;
}

export interface HeaderSearchCategory {
    id: number;
    slug: string;
    name: string;
}

export interface HeaderSearchSuggestionProduct {
    id: number;
    slug: string;
    name: string;
    url: string;
    base_image: FleetCartFile;
}
