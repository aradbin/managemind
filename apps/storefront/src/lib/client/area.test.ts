import { describe, expect, it } from 'vitest';
import { type GeoFile, geoIndex, placeName } from './area';

const geo: GeoFile = {
  v: '1',
  d: [[3, 'ঢাকা', 'Dhaka']],
  s: [
    [47, 3, 'ঢাকা', 'Dhaka'],
    [48, 3, 'গাজীপুর', 'Gazipur'],
  ],
  a: [
    [512, 47, 'ধানমন্ডি', 'Dhanmondi'],
    [513, 47, 'মোহাম্মদপুর', 'Mohammadpur'],
    [600, 48, 'কালীগঞ্জ', 'Kaliganj'],
  ],
};

describe('geoIndex', () => {
  it('finds an area with its district and division', () => {
    expect(geoIndex(geo, 'en').find(512)).toMatchObject({
      name: 'Dhanmondi',
      place: 'Dhaka, Dhaka',
      districtId: 47,
      divisionId: 3,
    });
    expect(geoIndex(geo, 'bn').find(600)?.name).toBe('কালীগঞ্জ');
    expect(geoIndex(geo, 'en').find(1)).toBeNull();
  });

  it('ranks names that start with the text, then contain it, then their district', () => {
    const en = geoIndex(geo, 'en');
    expect(en.search('d')).toEqual([]);
    expect(en.search('dha').map((p) => p.name)).toEqual(['Dhanmondi', 'Mohammadpur']);
    expect(en.search('mad').map((p) => p.name)).toEqual(['Mohammadpur']);
    expect(en.search('gazi').map((p) => p.name)).toEqual(['Kaliganj']);
    expect(
      geoIndex(geo, 'bn')
        .search('ধান')
        .map((p) => p.area[0]),
    ).toEqual([512]);
  });

  it('names rows in the page’s language', () => {
    expect(placeName('bn', geo.s[0] as never)).toBe('ঢাকা');
    expect(placeName('en', geo.s[1] as never)).toBe('Gazipur');
  });
});
