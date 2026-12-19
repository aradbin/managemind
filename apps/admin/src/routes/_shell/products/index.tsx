import { createFileRoute } from '@tanstack/react-router';
import {
  defined,
  searchFlag,
  searchOneOf,
  searchPage,
  searchText,
  searchUuid,
  searchUuids,
} from '../../../lib/search';
import { ProductsPage } from '../../../pages/products';

// The list's filters live in the URL, so a filtered list can be shared and survives a reload.
export const Route = createFileRoute('/_shell/products/')({
  validateSearch: (search: Record<string, unknown>) =>
    defined({
      q: searchText(search.q, 100),
      status: searchOneOf(search.status, ['draft', 'active', 'archived'] as const),
      categoryId: searchUuids(search.categoryId),
      collectionId: searchUuid(search.collectionId),
      brandValueId: searchUuids(search.brandValueId),
      tag: searchText(search.tag, 50),
      lowStock: searchFlag(search.lowStock),
      noPrice: searchFlag(search.noPrice),
      sort: searchOneOf(search.sort, [
        'title',
        '-title',
        'price',
        '-price',
        'variants',
        '-variants',
        'stock',
        '-stock',
      ] as const),
      page: searchPage(search.page),
    }),
  component: ProductsPage,
});
