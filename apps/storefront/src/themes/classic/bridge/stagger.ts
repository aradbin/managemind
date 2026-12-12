// Parts of the page marked data-mm-later are set up by Alpine one per task,
// right after it starts, instead of all in the one task Alpine.start() runs
// (theme-replacement-plan §3A, owner Dec 12). That task took 450–770 ms on
// Lighthouse's simulated phone, all of it counted as blocking time; split, the
// browser can answer a tap between parts. Marked "early" (the layout's hidden
// panels: side menu, side cart, popups) go first, then the rest in page
// order, within moments of loading. Marked "near" (the home page's sections
// after the first) wait until they come within a screen of the viewport,
// then join the same one-per-task queue (owner Dec 12, after the preview's
// home page measured 215 ms against the 200 ms budget): a section far down
// the page costs nothing until the shopper scrolls towards it.

export const LATER = 'data-mm-later';

/** Calls `near` once, when any of `boxes` comes within a screen of the viewport. */
export type Watch = (boxes: Element[], near: () => void) => void;

const watchViewport: Watch = (boxes, near) => {
  if (typeof IntersectionObserver === 'undefined') return near();
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      near();
    },
    { rootMargin: '100% 0px' },
  );
  for (const box of boxes) io.observe(box);
};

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
  watch: Watch = watchViewport,
): void {
  // Alpine.start() leaves marked elements and everything inside them alone.
  alpine.interceptInit((el, skip) => {
    if (el.hasAttribute(LATER)) skip();
  });
  doc.addEventListener('alpine:initialized', () => {
    const queue = [
      ...Array.from(doc.querySelectorAll(`[${LATER}="early"]`)),
      ...Array.from(
        doc.querySelectorAll(`[${LATER}]:not([${LATER}="early"]):not([${LATER}="near"])`),
      ),
    ];
    let running = false;
    const step = () => {
      const el = queue.shift();
      if (el) {
        el.removeAttribute(LATER);
        alpine.initTree(el);
      }
      running = queue.length > 0;
      if (running) next(step);
    };
    const add = (el: Element) => {
      queue.push(el);
      if (!running) {
        running = true;
        next(step);
      }
    };
    if (queue.length) {
      running = true;
      next(step);
    }
    // A "near" wrapper is display: contents, with no box of its own, so its
    // children are watched; one with none is set up straight away.
    for (const el of Array.from(doc.querySelectorAll(`[${LATER}="near"]`))) {
      const boxes = Array.from(el.children ?? []);
      if (boxes.length) watch(boxes, () => add(el));
      else add(el);
    }
  });
}
