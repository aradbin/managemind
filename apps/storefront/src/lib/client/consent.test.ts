import { afterEach, describe, expect, it, vi } from 'vitest';
import { choiceCookie, readChoice, shown, whenShown } from './consent';

describe('a prerendered page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('waits until it is shown', async () => {
    const events = new EventTarget();
    const doc = Object.assign(events, { prerendering: true });
    vi.stubGlobal('document', doc);
    let done = false;
    const wait = shown().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    doc.prerendering = false;
    doc.dispatchEvent(new Event('prerenderingchange'));
    await wait;
    expect(done).toBe(true);
  });

  it('goes on at once when shown', async () => {
    vi.stubGlobal('document', { prerendering: false });
    let ran = false;
    whenShown(() => {
      ran = true;
    });
    expect(ran).toBe(true);
    await shown();
  });
});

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
