import { describe, expect, it } from 'vitest';
import { ShopError } from './api';
import { createFormat } from './format';
import {
  confirmProblem,
  expectation,
  headline,
  type OrderView,
  stage,
  steps,
  trackProblem,
} from './order';

const f = createFormat({
  locale: 'en',
  numerals: 'latin',
  msg: {
    'status.cancelled': 'Cancelled',
    'delivery.failed': 'Delivery failed',
    'step.placed': 'Placed',
    'track.waiting': 'Waiting for the shop',
    'step.prepared': 'Prepared',
    'step.onTheWay': 'On the way',
    'step.delivered': 'Delivered',
    'track.expectLater': 'Date comes once confirmed',
    'track.expected': 'Expected {date}',
  },
});

const o = (status: string, deliveryStatus: string) => ({ status, deliveryStatus });

describe('where the order is', () => {
  it('maps status and delivery to five steps', () => {
    expect(stage(o('cancelled', 'pending'))).toBe(-1);
    expect(stage(o('pending', 'pending'))).toBe(1);
    expect(stage(o('confirmed', 'pending'))).toBe(2);
    expect(stage(o('processing', 'partially_shipped'))).toBe(3);
    expect(stage(o('completed', 'delivered'))).toBe(5);
  });

  it('heads with the order’s status, then the parcel’s', () => {
    expect(headline(f, o('cancelled', 'x'), -1)).toBe('Cancelled');
    expect(headline(f, o('processing', 'failed'), 3)).toBe('Delivery failed');
    expect(headline(f, o('pending', 'pending'), 1)).toBe('Waiting for the shop');
  });

  it('marks steps done, now and to do', () => {
    expect(steps(f, 2).map((s) => s.state)).toEqual(['done', 'done', 'now', 'todo', 'todo']);
    expect(steps(f, 5).every((s) => s.state === 'done')).toBe(true);
  });

  it('says when it should arrive', () => {
    const view = { expectedDelivery: { from: '2026-03-02', to: '2026-03-02' } } as OrderView;
    expect(expectation(f, view, 1)).toBe('Date comes once confirmed');
    expect(expectation(f, view, 2)).toMatch(/^Expected Mon,? 2 Mar$/);
    expect(expectation(f, { ...view, expectedDelivery: null }, 2)).toBe('');
  });
});

describe('problems', () => {
  it('reads tracking and confirmation refusals', () => {
    expect(trackProblem(new ShopError(429, 'rate_limited', {}))).toBe('locked');
    expect(trackProblem(new ShopError(404, 'not_found', {}))).toBe('notFound');
    expect(confirmProblem(new ShopError(404, 'not_found', {}))).toBe('gone');
    expect(confirmProblem(new Error('x'))).toBe('error');
  });
});
