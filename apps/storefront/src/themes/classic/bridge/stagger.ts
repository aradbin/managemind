// Parts of the page marked data-mm-later are set up by Alpine one per task,
// right after it starts, instead of all in the one task Alpine.start() runs
// (theme-replacement-plan §3A, owner Dec 12). That task took 450–770 ms on
// Lighthouse's simulated phone, all of it counted as blocking time; split, the
// browser can answer a tap between parts. Marked "early" (the layout's hidden
// panels: side menu, side cart, popups) go first, then the rest (the home
// page's sections after the first) in page order. Every part is still set up
// within moments of loading, whether or not the shopper scrolls.

export const LATER = 'data-mm-later';

interface AlpineLike {
  interceptInit(callback: (el: Element, skip: () => void) => void): void;
  initTree(el: Element): void;
}

interface DocLike {
  addEventListener(type: 'alpine:initialized', listener: () => void): void;
  querySelectorAll(selectors: string): ArrayLike<Element>;
}

export function staggerInit(
  alpine: AlpineLike,
  doc: DocLike,
  next: (step: () => void) => void = (step) => setTimeout(step, 0),
): void {
  // Alpine.start() leaves marked elements and everything inside them alone.
  alpine.interceptInit((el, skip) => {
    if (el.hasAttribute(LATER)) skip();
  });
  doc.addEventListener('alpine:initialized', () => {
    const queue = [
      ...Array.from(doc.querySelectorAll(`[${LATER}="early"]`)),
      ...Array.from(doc.querySelectorAll(`[${LATER}]:not([${LATER}="early"])`)),
    ];
    const step = () => {
      const el = queue.shift();
      if (!el) return;
      el.removeAttribute(LATER);
      alpine.initTree(el);
      if (queue.length) next(step);
    };
    if (queue.length) next(step);
  });
}
