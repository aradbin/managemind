import { createFileRoute } from '@tanstack/react-router';
import { defined, searchUuid } from '../../../lib/search';
import { OrderImportPage } from '../../../pages/order-import';

// The job ID is in the URL, so a closed tab picks up where it stopped.
export const Route = createFileRoute('/_shell/orders/import')({
  validateSearch: (search: Record<string, unknown>) => defined({ job: searchUuid(search.job) }),
  component: OrderImportPage,
});
