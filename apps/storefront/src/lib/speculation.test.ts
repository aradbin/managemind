import { describe, expect, it } from 'vitest';
import { speculationPatterns, speculationRules } from './speculation';

describe('speculation rules (theme-replacement-plan D10)', () => {
  it('prefetches on hover and prerenders as a tap begins', () => {
    const rules = JSON.parse(speculationRules());
    expect(rules.prefetch[0]).toMatchObject({ source: 'document', eagerness: 'moderate' });
    expect(rules.prerender[0]).toMatchObject({ source: 'document', eagerness: 'conservative' });
    expect(rules.prerender[0].where).toEqual(rules.prefetch[0].where);
  });

  it('names only the pages cached for everyone', () => {
    const patterns = speculationPatterns();
    expect(patterns).toContain('/{:lang(bn|en)}?');
    expect(patterns).toContain('/{:lang(bn|en)/}?products/*');
    expect(patterns).toContain('/{:lang(bn|en)/}?contact');
    for (const shopper of [
      'cart',
      'checkout',
      'account',
      'track',
      'compare',
      'orders',
      'api',
      'search',
      'confirm',
    ]) {
      expect(patterns.some((p) => p.includes(shopper))).toBe(false);
    }
  });
});
