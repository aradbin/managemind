import { describe, expect, it } from 'vitest';
import { compareList, MAX_COMPARE } from './compare';

const storage = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
};

describe('compareList', () => {
  it('keeps IDs per store, oldest first, without repeats', () => {
    const s = storage();
    const a = compareList('a', s);
    a.add('1');
    a.add('2');
    a.add('1');
    expect(a.ids()).toEqual(['2', '1']);
    expect(compareList('b', s).ids()).toEqual([]);
  });

  it('drops the oldest past the limit', () => {
    const list = compareList('a', storage());
    for (let i = 1; i <= MAX_COMPARE + 1; i++) list.add(String(i));
    expect(list.ids()).toEqual(['2', '3', '4', '5']);
  });

  it('removes, and forgets products no longer for sale', () => {
    const list = compareList('a', storage());
    for (const id of ['1', '2', '3']) list.add(id);
    list.remove('2');
    list.keep(['3']);
    expect(list.ids()).toEqual(['3']);
  });

  it('survives bad or missing storage', () => {
    const s = storage();
    s.map.set('mm_compare:a', '{oops');
    expect(compareList('a', s).ids()).toEqual([]);
    const none = compareList('a', null);
    none.add('1');
    expect(none.ids()).toEqual(['1']);
  });
});
