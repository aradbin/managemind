import { describe, expect, it } from 'vitest';
import { KEEP, recentlyViewed } from './recent';

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
}

describe('recentlyViewed', () => {
  it('keeps the newest first, per language, without repeats', () => {
    const s = memory();
    const r = recentlyViewed<{ t: string }>('demo', s);
    r.remember('a', 'en', { t: 'A' });
    r.remember('b', 'en', { t: 'B' });
    r.remember('a', 'bn', { t: 'এ' });
    expect(r.ids()).toEqual(['a', 'b']);
    expect(r.list('en')).toEqual([{ t: 'A' }, { t: 'B' }]);
    expect(r.list('bn')).toEqual([{ t: 'এ' }]);
    expect(r.list('en', { except: 'a' })).toEqual([{ t: 'B' }]);
    expect(s.m.has('mm_recent:demo')).toBe(true);
  });

  it('keeps 12, forgets after 60 days, and clears', () => {
    let now = 0;
    const s = memory();
    const r = recentlyViewed<number>('demo', s, () => now);
    for (let i = 0; i < 15; i++) r.remember(String(i), 'en', i);
    expect(r.list('en')).toHaveLength(KEEP);
    expect(r.list('en', { limit: 4 })).toEqual([14, 13, 12, 11]);
    now = 61 * 86_400_000;
    expect(r.list('en')).toEqual([]);
    now = 0;
    r.clear();
    expect(s.m.size).toBe(0);
  });

  it('survives storage that is missing or broken', () => {
    const r = recentlyViewed<number>('demo', null);
    r.remember('a', 'en', 1);
    expect(r.list('en')).toEqual([]);
    const s = memory();
    s.m.set('mm_recent:demo', 'not json');
    expect(recentlyViewed('demo', s).list('en')).toEqual([]);
  });
});
