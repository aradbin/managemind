import type { HeaderSearchCategory, HeaderSearchSuggestionProduct } from "../../../types/models";

export type Suggestion = HeaderSearchCategory | HeaderSearchSuggestionProduct;

export type SearchProps = {
    categories: HeaderSearchCategory[];
    initialQuery: string;
    initialCategory: string;
};

export type HeaderSearchMixin = ThisType<any> & Record<string, unknown>;
