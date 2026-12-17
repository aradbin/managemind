import { describe, expect, it } from 'vitest';
import {
  customerColumns,
  groupCustomers,
  type ImportCustomer,
  isOrderSheet,
  mapCustomerHeaders,
  matchCustomerColumns,
  matchPlace,
  matchPlaceInText,
  orderSheetColumns,
  parseCustomerRow,
} from './customer-import';

describe('customer import', () => {
  it('recognizes WooCommerce’s customer export headers', () => {
    const cols = mapCustomerHeaders([
      'Customer ID',
      'First Name',
      'Last Name',
      'Email',
      'Billing Phone',
      'Billing Address 1',
      'Billing City',
      'Billing State',
    ]);
    expect(cols).toMatchObject({
      firstName: 1,
      lastName: 2,
      email: 3,
      phone: 4,
      address: 5,
      area: 6,
      district: 7,
    });
    const r = parseCustomerRow(
      [
        '7',
        'Rahim',
        'Uddin',
        'R@Example.test',
        '01712-345678',
        'House 5, Road 3',
        'Dhanmondi',
        'Dhaka',
      ],
      cols,
      2,
    );
    expect(r.customer).toMatchObject({
      row: 2,
      phone: '+8801712345678',
      name: 'Rahim Uddin',
      email: 'r@example.test',
      addresses: [{ divisionId: 6, districtId: 47, areaId: 513, line: 'House 5, Road 3' }],
    });
    expect(r.warnings).toEqual([]);
  });

  it('matches places in Bangla, old spellings, and a unique area without a district', () => {
    expect(matchPlace('ধানমন্ডি', 'ঢাকা')?.areaId).toBe(513);
    expect(matchPlace('Kotwali', 'Chittagong')?.districtId).toBe(8);
    expect(matchPlace('Dhanmondi', undefined)?.areaId).toBe(513);
    // Kotwali is in Dhaka and Chattogram: ambiguous without a district.
    expect(matchPlace('Kotwali', undefined)).toBeNull();
    expect(matchPlace('Nowhere', 'Dhaka')).toBeNull();
  });

  it('keeps an unmatched address in the note with a warning, and refuses a bad phone', () => {
    const cols = mapCustomerHeaders(['নাম', 'মোবাইল', 'ঠিকানা', 'থানা', 'ট্যাগ']);
    const r = parseCustomerRow(['করিম', '০১৮১২৩৪৫৬৭৮', 'বাসা ৩', 'অজানা', 'VIP, wholesale'], cols, 3);
    expect(r.customer).toMatchObject({
      phone: '+8801812345678',
      tags: ['vip', 'wholesale'],
      addresses: [],
    });
    expect(r.customer?.note).toContain('বাসা ৩');
    expect(r.warnings[0]?.code).toBe('unmatched');
    expect(
      parseCustomerRow(['X', '12345'], mapCustomerHeaders(['name', 'phone']), 4).errors[0]?.field,
    ).toBe('phone');
  });

  it('finds the area in a whole address written in one cell', () => {
    const mirpur = matchPlace('Mirpur', 'Dhaka');
    expect(matchPlaceInText('House 5, Road 3, Mirpur 10, Dhaka')).toEqual(mirpur);
    expect(matchPlaceInText('বাসা ৫, মিরপুর ১০, ঢাকা')).toEqual(mirpur);
    // The district from its own column.
    expect(matchPlaceInText('Flat 3B, Mirpur 10', 'Dhaka')).toEqual(mirpur);
    // The district's own-name area only when no other is named.
    expect(matchPlaceInText('Kandirpar, Comilla')?.areaId).toBe(
      matchPlace('Comilla Sadar', 'Comilla')?.areaId,
    );
    expect(matchPlaceInText('Batisha bazar, Chauddagram, Comilla')?.areaId).toBe(
      matchPlace('Chauddagram', 'Comilla')?.areaId,
    );
    // Mirpur is in Dhaka and Kushtia, "tala" is a floor here: without a district, nothing.
    expect(matchPlaceInText('4th tala, Mirpur 10')).toBeNull();
    expect(matchPlaceInText('Road 12, Dhanmondi')).toEqual(matchPlace('Dhanmondi', 'Dhaka'));
    expect(matchPlaceInText('Somewhere far')).toBeNull();
  });

  it('keeps a one-cell address with the area found in it', () => {
    const cols = mapCustomerHeaders(['Customer Name', 'Phone', 'Address']);
    const r = parseCustomerRow(['Sumi', '01912345678', 'House 7, Mirpur 2, Dhaka'], cols, 2);
    expect(r.warnings).toEqual([]);
    expect(r.customer?.addresses).toEqual([
      { ...matchPlace('Mirpur', 'Dhaka'), line: 'House 7, Mirpur 2, Dhaka' },
    ]);
    const unknown = parseCustomerRow(['Sumi', '01912345678', 'near the big mosque'], cols, 3);
    expect(unknown.warnings).toMatchObject([{ field: 'address', key: 'customerArea' }]);
  });

  it('reads Banglish headers, and a column of mobile numbers as the phone', () => {
    expect(mapCustomerHeaders(['Kretar nam', 'Mobile nambar', 'Thikana', 'Jela'])).toEqual({
      name: 0,
      phone: 1,
      address: 2,
      district: 3,
    });
    const choices = matchCustomerColumns(
      ['Nam', 'যোগাযোগের মাধ্যম', 'Extra'],
      [
        ['Rina', '01712345678', 'x'],
        ['Mina', '+8801812345678', 'y'],
        ['Tina', '01912-345678', ''],
      ],
    );
    expect(choices).toEqual(['name', 'phone', null]);
    expect(customerColumns(choices)).toEqual({ name: 0, phone: 1 });
  });

  it('knows a Facebook seller’s order sheet', () => {
    const header = [
      'Date',
      'Customer Name',
      'Phone',
      'Address',
      'Product',
      'Qty',
      'Amount',
      'Status',
    ];
    expect(isOrderSheet(header)).toBe(true);
    expect(orderSheetColumns(header)).toEqual([
      'date',
      null,
      null,
      null,
      'product',
      'quantity',
      'amount',
      'status',
    ]);
    expect(isOrderSheet(['Name', 'Phone', 'Address', 'Area'])).toBe(false);
    expect(isOrderSheet(['তারিখ', 'নাম', 'মোবাইল', 'পণ্য', 'টাকা'])).toBe(true);
  });

  it('makes rows with the same phone one customer, with each address', () => {
    const cols = mapCustomerHeaders(['Name', 'Phone', 'Address', 'Tags', 'Note']);
    const rows = [
      ['Rina', '01712345678', 'House 5, Mirpur 10, Dhaka', 'vip', 'likes red'],
      ['Shila', '01812345678', 'Road 2, Dhanmondi, Dhaka', '', ''],
      ['rina ', '01712-345678', 'Office, Gulshan 1, Dhaka', 'wholesale', 'likes red'],
      ['Rina Akter', '+8801712345678', 'House 5, Mirpur 10, Dhaka', '', 'pays by bKash'],
    ].map((cells, i) => parseCustomerRow(cells, cols, i + 2).customer as ImportCustomer);
    const { customers, warnings, combined } = groupCustomers(rows);
    expect(combined).toBe(2);
    expect(customers.map((c) => [c.row, c.name, c.addresses.length])).toEqual([
      [2, 'Rina', 2],
      [3, 'Shila', 1],
    ]);
    const rina = customers[0];
    expect(rina?.addresses.map((a) => a.line)).toEqual([
      'House 5, Mirpur 10, Dhaka',
      'Office, Gulshan 1, Dhaka',
    ]);
    expect(rina?.tags).toEqual(['vip', 'wholesale']);
    expect(rina?.note).toBe('likes red\npays by bKash');
    // "rina " is the same name; "Rina Akter" isn't.
    expect(warnings).toMatchObject([
      { row: 5, field: 'name', key: 'customerNameDiffers', params: { name: 'Rina', row: 2 } },
    ]);
  });

  it('keeps 10 addresses a customer, and says which were left out', () => {
    const cols = mapCustomerHeaders(['Name', 'Phone', 'Address']);
    const areas = [
      'Mirpur',
      'Gulshan',
      'Banani',
      'Badda',
      'Uttara East',
      'Motijheel',
      'Paltan',
      'Ramna',
      'Wari',
      'Demra',
      'Turag',
    ];
    const rows = areas.map(
      (area, i) =>
        parseCustomerRow(['Rina', '01712345678', `House ${i}, ${area}, Dhaka`], cols, i + 2)
          .customer as ImportCustomer,
    );
    const { customers, warnings } = groupCustomers(rows);
    expect(customers[0]?.addresses).toHaveLength(10);
    expect(warnings).toMatchObject([{ row: 12, key: 'customerTooManyAddresses' }]);
  });
});
