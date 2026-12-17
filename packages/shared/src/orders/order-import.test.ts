import { describe, expect, it } from 'vitest';
import {
  dateOrderOf,
  type GroupOptions,
  groupOrders,
  importOrder,
  matchOrderColumns,
  orderColumns,
  orderContext,
  orderStatusOf,
  orderTotal,
  parseOrderDate,
  parseOrderRow,
  parseProductCell,
  paymentOf,
  sourceOf,
} from './order-import';

const OPTIONS: GroupOptions = {
  open: 'skip',
  source: 'facebook',
  now: new Date('2026-12-17T00:00:00Z'),
};

/** A sheet read as the wizard reads it: its headers matched, every row parsed and grouped. */
function read(table: string[][], options: Partial<GroupOptions> = {}) {
  const [header = [], ...rows] = table;
  const choices = matchOrderColumns(header, rows);
  const columns = orderColumns(choices);
  const context = orderContext(rows, columns);
  const parsed = rows.map((cells, i) => parseOrderRow(cells, columns, i + 2, context));
  return { choices, ...groupOrders(parsed, { ...OPTIONS, ...options }) };
}

describe('order import: columns', () => {
  it('matches a Facebook seller’s order sheet', () => {
    expect(
      matchOrderColumns(
        ['Date', 'Customer Name', 'Mobile', 'Address', 'Product', 'Qty', 'Amount', 'Status'],
        [],
      ),
    ).toEqual(['date', 'name', 'phone', 'address', 'product', 'quantity', 'total', 'status']);
  });

  it('matches Bangla and Banglish headers', () => {
    expect(
      matchOrderColumns([
        'তারিখ',
        'নাম',
        'মোবাইল',
        'ঠিকানা',
        'পণ্য',
        'পরিমাণ',
        'দাম',
        'ডেলিভারি চার্জ',
        'মোট',
      ]),
    ).toEqual([
      'date',
      'name',
      'phone',
      'address',
      'product',
      'quantity',
      'unitPrice',
      'deliveryCharge',
      'total',
    ]);
  });

  it('matches a custom store’s line export, every variant column kept', () => {
    const choices = matchOrderColumns([
      'Order ID',
      'Order Date',
      'Billing Name',
      'Billing Phone',
      'Item Name',
      'SKU',
      'Size',
      'Color',
      'Unit Price',
      'Quantity',
      'Shipping',
      'Discount',
      'Order Total',
      'Payment Method',
    ]);
    expect(choices).toEqual([
      'number',
      'date',
      'name',
      'phone',
      'product',
      'sku',
      'variant',
      'variant',
      'unitPrice',
      'quantity',
      'deliveryCharge',
      'discount',
      'total',
      'payment',
    ]);
    expect(orderColumns(choices).variant).toEqual([6, 7]);
  });

  it('matches a seller’s own Bangla wording', () => {
    expect(matchOrderColumns(['কাস্টমারের নাম', 'কি নিলো', 'টাকা', 'স্ট্যাটাস'])).toEqual([
      'name',
      'product',
      'total',
      'status',
    ]);
  });

  it('takes a column of mobile numbers as the phone', () => {
    const choices = matchOrderColumns(
      ['Date', 'Name', 'Contact', 'Item'],
      [
        ['1/2/2025', 'Rina', '01711000001', 'Saree'],
        ['2/2/2025', 'Mina', '01811000002', 'Panjabi'],
      ],
    );
    expect(choices[2]).toBe('phone');
  });
});

describe('order import: dates', () => {
  it('reads the usual ways, in Dhaka time, noon without a time', () => {
    expect(parseOrderDate('2025-03-14')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('14/03/2025')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('14-3-25')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('14.03.2025 3:45 PM')).toBe('2025-03-14T15:45:00+06:00');
    expect(parseOrderDate('14 Mar 2025')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('March 14, 2025')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('১৪ মার্চ ২০২৫')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('১৪/০৩/২০২৫')).toBe('2025-03-14T12:00:00+06:00');
    expect(parseOrderDate('2025-03-14 09:05:00')).toBe('2025-03-14T09:05:00+06:00');
    expect(parseOrderDate('45730')).toBe('2025-03-14T12:00:00+06:00');
  });

  it('refuses what isn’t a real date', () => {
    expect(parseOrderDate('31/02/2025')).toBeNull();
    expect(parseOrderDate('yesterday')).toBeNull();
    expect(parseOrderDate('14/03/2025 25:00')).toBeNull();
  });

  it('reads day first unless the column shows month first', () => {
    expect(dateOrderOf(['03/04/2025', '05/06/2025'])).toBe('dmy');
    expect(dateOrderOf(['03/14/2025', '04/02/2025'])).toBe('mdy');
    expect(parseOrderDate('03/04/2025', 'mdy')).toBe('2025-03-04T12:00:00+06:00');
    expect(parseOrderDate('03/04/2025')).toBe('2025-04-03T12:00:00+06:00');
  });
});

describe('order import: words', () => {
  it('maps statuses, blank as completed', () => {
    expect(orderStatusOf('Delivered')).toBe('completed');
    expect(orderStatusOf('')).toBe('completed');
    expect(orderStatusOf('বাতিল')).toBe('cancelled');
    expect(orderStatusOf('Returned')).toBe('returned');
    expect(orderStatusOf('pending')).toBe('open');
    expect(orderStatusOf('maybe')).toBeNull();
  });

  it('maps payment methods and sources', () => {
    expect(paymentOf('')).toBe('cod');
    expect(paymentOf('বিকাশ')).toBe('bkash');
    expect(paymentOf('Card')).toBe('other');
    expect(paymentOf('crypto')).toBeNull();
    expect(sourceOf('FB')).toBe('facebook');
    expect(sourceOf('Inbox')).toBe('messenger');
  });
});

describe('order import: products in one cell', () => {
  it('reads quantities and variants', () => {
    expect(parseProductCell('Cotton Panjabi x2, Silk Saree')).toEqual([
      { title: 'Cotton Panjabi', quantity: 2, variant: null },
      { title: 'Silk Saree', quantity: 1, variant: null },
    ]);
    expect(parseProductCell('2 pcs Kurti (M, Red) + Orna ৩টি')).toEqual([
      { title: 'Kurti', quantity: 2, variant: 'M, Red' },
      { title: 'Orna', quantity: 3, variant: null },
    ]);
    expect(parseProductCell('Panjabi (Size: XL) - 2 pcs')).toEqual([
      { title: 'Panjabi', quantity: 2, variant: 'XL' },
    ]);
  });

  it('never splits a number', () => {
    expect(parseProductCell('Saree 1,200 collection')).toEqual([
      { title: 'Saree 1,200 collection', quantity: 1, variant: null },
    ]);
  });
});

describe('order import: orders', () => {
  it('reads a Facebook seller’s sheet: one row an order, the total shared by quantity', () => {
    const { orders, errors, warnings } = read([
      ['Date', 'Name', 'Phone', 'Address', 'Product', 'Amount', 'Status'],
      [
        '14/03/2025',
        'Rina',
        '01711000001',
        'House 5, Mirpur 10, Dhaka',
        'Cotton Panjabi x2, Silk Saree',
        '3,550/-',
        'Delivered',
      ],
      ['15/03/2025', 'Mina', '01811000002', 'Dhanmondi, Dhaka', 'Kurti', '1200', 'cancel'],
    ]);
    expect(errors).toEqual([]);
    expect(orders).toHaveLength(2);
    const [rina, mina] = orders;
    expect(rina?.lines.map((l) => [l.title, l.quantity, l.unitPrice])).toEqual([
      ['Cotton Panjabi', 2, 118_334],
      ['Silk Saree', 1, 118_333],
    ]);
    expect(rina && orderTotal(rina)).toBe(355_000);
    expect(rina?.customer.addresses).toHaveLength(1);
    expect(rina?.status).toBe('completed');
    expect(rina?.source).toBe('facebook');
    expect(mina?.status).toBe('cancelled');
    expect(mina?.lines[0]?.unitPrice).toBe(120_000);
    expect(warnings.map((w) => w.key)).toContain('orderPricesShared');
    expect(rina && importOrder.safeParse(rina).success).toBe(true);
  });

  it('groups line rows by order number, continuation rows included', () => {
    const { orders, errors } = read([
      [
        'Order No',
        'Date',
        'Name',
        'Phone',
        'Product',
        'SKU',
        'Size',
        'Price',
        'Qty',
        'Shipping',
        'Total',
      ],
      [
        '1001',
        '2025-01-05',
        'Rina',
        '01711000001',
        'Panjabi',
        'PJ-1',
        'M',
        '1500',
        '2',
        '60',
        '3560',
      ],
      ['1001', '2025-01-05', 'Rina', '01711000001', 'Cap', '', '', '500', '1', '60', '3560'],
      ['', '', '', '', 'Socks', '', '', '0', '1', '', ''],
      ['1000', '2025-01-04', 'Mina', '01811000002', 'Saree', '', '', '2000', '1', '0', '1900'],
    ]);
    expect(errors).toEqual([]);
    // Oldest first.
    expect(orders.map((o) => o.number)).toEqual(['1000', '1001']);
    const [mina, rina] = orders;
    expect(rina?.lines.map((l) => [l.title, l.sku, l.variant, l.quantity])).toEqual([
      ['Panjabi', 'PJ-1', 'M', 2],
      ['Cap', null, null, 1],
      ['Socks', null, null, 1],
    ]);
    // 3000 + 500 + 0 + 60 delivery = 3560.
    expect(rina && orderTotal(rina)).toBe(356_000);
    expect(rina?.discount).toBe(0);
    // 2000 against 1900: the difference is a discount.
    expect(mina?.discount).toBe(10_000);
  });

  it('takes a total above the products as the delivery charge when none is given', () => {
    const { orders, warnings } = read([
      ['Date', 'Phone', 'Name', 'Product', 'Price', 'Total'],
      ['1/1/2025', '01711000001', 'Rina', 'Saree', '1000', '1060'],
    ]);
    expect(orders[0]?.deliveryFee).toBe(6000);
    expect(warnings.map((w) => w.key)).toContain('orderDeliveryFromTotal');
  });

  it('refuses a total above products and delivery', () => {
    const { orders, errors } = read([
      ['Date', 'Phone', 'Name', 'Product', 'Price', 'Delivery Charge', 'Total'],
      ['1/1/2025', '01711000001', 'Rina', 'Saree', '1000', '60', '1500'],
    ]);
    expect(orders).toEqual([]);
    expect(errors.map((e) => [e.row, e.key])).toEqual([[2, 'orderTotalMismatch']]);
  });

  it('reads each row’s amount as its line’s when one order’s rows differ', () => {
    const { orders } = read([
      ['Order', 'Date', 'Phone', 'Name', 'Product', 'Amount'],
      ['A1', '1/1/2025', '01711000001', 'Rina', 'Panjabi', '1200'],
      ['A1', '1/1/2025', '01711000001', 'Rina', 'Saree', '2300'],
    ]);
    expect(orders[0]?.lines.map((l) => l.unitPrice)).toEqual([120_000, 230_000]);
    expect(orders[0] && orderTotal(orders[0])).toBe(350_000);
  });

  it('leaves out or completes orders not delivered yet', () => {
    const table = [
      ['Date', 'Phone', 'Name', 'Product', 'Amount', 'Status'],
      ['1/1/2025', '01711000001', 'Rina', 'Saree', '1000', 'Pending'],
    ];
    const skipped = read(table);
    expect(skipped.orders).toEqual([]);
    expect(skipped.skippedOpen).toBe(1);
    const completed = read(table, { open: 'completed' });
    expect(completed.orders[0]?.status).toBe('completed');
  });

  it('reports each row’s problems on its own row', () => {
    const { orders, errors, failed } = read([
      ['Date', 'Phone', 'Name', 'Product', 'Amount', 'Status'],
      ['someday', '01711000001', 'Rina', 'Saree', '1000', ''],
      ['1/1/2025', '123', 'Mina', 'Saree', '1000', ''],
      ['1/1/2025', '01911000003', 'Lina', '', '1000', ''],
      ['1/1/2025', '01911000004', 'Tina', 'Saree', 'inbox', ''],
      ['1/1/2025', '01911000005', 'Bina', 'Saree', '', 'maybe'],
      ['1/1/2030', '01911000006', 'Dina', 'Saree', '500', ''],
    ]);
    expect(orders).toEqual([]);
    expect(failed).toBe(6);
    expect(errors.map((e) => [e.row, e.field, e.key])).toEqual([
      [2, 'date', 'orderDate'],
      [3, 'phone', 'customerPhone'],
      [4, 'product', 'orderProduct'],
      [5, 'total', 'orderAmount'],
      [5, 'total', 'orderNoPrice'],
      [6, 'status', 'orderStatus'],
      [6, 'total', 'orderNoPrice'],
      [7, 'date', 'orderDateRange'],
    ]);
  });

  it('keeps one order a day per phone, a second row joining it', () => {
    const { orders } = read([
      ['Date', 'Phone', 'Name', 'Product', 'Price'],
      ['1/1/2025', '01711000001', 'Rina', 'Saree', '1000'],
      ['1/1/2025', '01711000001', 'Rina', 'Orna', '300'],
      ['2/1/2025', '01711000001', 'Rina', 'Saree', '1000'],
    ]);
    expect(orders.map((o) => o.lines.length)).toEqual([2, 1]);
  });
});
