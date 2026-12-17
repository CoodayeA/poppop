import { useEffect, useState, type RefObject } from 'react';

/**
 * True while a scroll container has content hidden below its bottom edge, so a fade can hint at it.
 * Re-checks on scroll and whenever the container or its content element resizes; pass `key` to
 * re-attach when the content element is swapped (e.g. a tab change).
 */
export function useMoreBelow(ref: RefObject<HTMLElement | null>, key?: unknown): boolean {
  const [moreBelow, setMoreBelow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(el);
    for (const child of Array.from(el.children)) observer?.observe(child);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [ref, key]);

  return moreBelow;
}
