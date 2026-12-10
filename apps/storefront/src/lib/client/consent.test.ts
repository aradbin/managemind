import { describe, expect, it } from 'vitest';
import { choiceCookie, readChoice } from './consent';

describe('the consent cookie', () => {
  it('reads the choice', () => {
    expect(readChoice('a=1; mm_consent=granted; b=2')).toBe('granted');
    expect(readChoice('mm_consent=denied')).toBe('denied');
    expect(readChoice('mm_consent=maybe')).toBeNull();
    expect(readChoice('')).toBeNull();
  });

  it('keeps it six months, Secure on https', () => {
    expect(choiceCookie('granted', true)).toBe(
      'mm_consent=granted; Path=/; Max-Age=15552000; SameSite=Lax; Secure',
    );
    expect(choiceCookie('denied', false)).not.toContain('Secure');
  });
});
