import { describe, expect, it } from 'vitest';
import { LATER, staggerInit } from './stagger';

function el(name: string, later: boolean) {
  const attrs = new Set(later ? [LATER] : []);
  return {
    name,
    hasAttribute: (a: string) => attrs.has(a),
    removeAttribute: (a: string) => attrs.delete(a),
  } as unknown as Element & { name: string };
}

describe('staggerInit', () => {
  it('skips marked elements at start, then sets each up in its own task, in order', () => {
    let intercept: (el: Element, skip: () => void) => void = () => {};
    const inited: string[] = [];
    const alpine = {
      interceptInit: (cb: typeof intercept) => {
        intercept = cb;
      },
      initTree: (e: Element) => inited.push((e as Element & { name: string }).name),
    };
    const first = el('first', false);
    const second = el('second', true);
    const third = el('third', true);
    let started = () => {};
    const doc = {
      addEventListener: (_: string, l: () => void) => {
        started = l;
      },
      querySelectorAll: (q: string) =>
        q.endsWith('="near"]') ? [] : q.endsWith('="early"]') ? [] : [second, third],
    };
    const tasks: Array<() => void> = [];
    staggerInit(alpine, doc, (step) => tasks.push(step));

    const skipped: string[] = [];
    for (const e of [first, second, third])
      intercept(e, () => skipped.push((e as typeof first).name));
    expect(skipped).toEqual(['second', 'third']);

    started();
    expect(inited).toEqual([]);
    tasks.shift()?.();
    expect(inited).toEqual(['second']);
    expect(second.hasAttribute(LATER)).toBe(false);
    tasks.shift()?.();
    expect(inited).toEqual(['second', 'third']);
    expect(tasks).toEqual([]);
  });

  it('schedules nothing when no element is marked', () => {
    let started = () => {};
    const tasks: Array<() => void> = [];
    staggerInit(
      { interceptInit: () => {}, initTree: () => {} },
      { addEventListener: (_: string, l: () => void) => (started = l), querySelectorAll: () => [] },
      (step) => tasks.push(step),
    );
    started();
    expect(tasks).toEqual([]);
  });
});

it('sets up early parts first, then the rest in page order', () => {
  const inited: string[] = [];
  let started = () => {};
  const tasks: Array<() => void> = [];
  const section = el('section', true);
  const panel = el('panel', true);
  staggerInit(
    {
      interceptInit: () => {},
      initTree: (e: Element) => inited.push((e as Element & { name: string }).name),
    },
    {
      addEventListener: (_: string, l: () => void) => (started = l),
      querySelectorAll: (q: string) =>
        q.endsWith('="near"]') ? [] : q.endsWith('="early"]') ? [panel] : [section],
    },
    (step) => tasks.push(step),
  );
  started();
  while (tasks.length) tasks.shift()?.();
  expect(inited).toEqual(['panel', 'section']);
});

it('sets up "near" parts only when they come near the viewport, one per task', () => {
  const inited: string[] = [];
  let started = () => {};
  const tasks: Array<() => void> = [];
  const watched: Array<() => void> = [];
  const box = {} as Element;
  const far = Object.assign(el('far', true), { children: [box] });
  const empty = Object.assign(el('empty', true), { children: [] });
  staggerInit(
    {
      interceptInit: () => {},
      initTree: (e: Element) => inited.push((e as Element & { name: string }).name),
    },
    {
      addEventListener: (_: string, l: () => void) => (started = l),
      querySelectorAll: (q: string) => (q.endsWith('="near"]') ? [far, empty] : []),
    },
    (step) => tasks.push(step),
    (boxes, near) => {
      expect(boxes).toEqual([box]);
      watched.push(near);
    },
  );
  started();
  // A wrapper with nothing to watch is set up straight away.
  while (tasks.length) tasks.shift()?.();
  expect(inited).toEqual(['empty']);
  expect(watched).toHaveLength(1);
  // The other waits until the shopper scrolls near it.
  watched[0]?.();
  expect(inited).toEqual(['empty']);
  tasks.shift()?.();
  expect(inited).toEqual(['empty', 'far']);
  expect(tasks).toEqual([]);
});
