import { useEffect, useRef, useState } from 'react';

/**
 * Per-screen scroll position (K2/K24) and "tap the tab again to go up" (K3).
 *
 * Screens differ in where their scrollbar lives: some scroll the page shell,
 * others (task list, habits, calendar) scroll an inner pane. Both are marked
 * `data-scroll-root`, and the page wrapper carries `data-page`, so this hook can
 * find the right element without every screen having to hand one over.
 */

const pageEl = (key: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-page="${CSS.escape(key)}"]`);

/** The element that actually scrolls on the given screen. */
export function scrollRootFor(key: string): HTMLElement | null {
  const page = pageEl(key);
  if (!page) return null;
  const inner = page.querySelector<HTMLElement>('[data-scroll-root]');
  return inner ?? page;
}

/** K3 — used when the already-active tab is tapped again. */
export function scrollRootToTop(key: string): void {
  const el = scrollRootFor(key);
  if (!el || el.scrollTop === 0) return;
  el.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Remember where each screen was left, and put it back on return.
 *
 * Positions live in a ref rather than the persisted store: coming back to
 * yesterday's scroll offset after a restart would be surprising, and the list
 * underneath it will have changed anyway.
 */
export function useScrollMemory(key: string): void {
  const positions = useRef(new Map<string, number>());

  useEffect(() => {
    let frame = 0;
    let el: HTMLElement | null = null;
    const onScroll = () => { if (el) positions.current.set(key, el.scrollTop); };

    // The outgoing screen is still mounted while the page transition runs, so
    // the element for this key may not exist for another frame or two.
    let attempts = 0;
    const attach = () => {
      el = scrollRootFor(key);
      if (!el) {
        if (attempts++ < 12) { frame = requestAnimationFrame(attach); }
        return;
      }
      const saved = positions.current.get(key) ?? 0;
      if (saved > 0 && el.scrollHeight > el.clientHeight) el.scrollTop = saved;
      el.addEventListener('scroll', onScroll, { passive: true });
    };
    frame = requestAnimationFrame(attach);

    return () => {
      cancelAnimationFrame(frame);
      if (el) { positions.current.set(key, el.scrollTop); el.removeEventListener('scroll', onScroll); }
    };
  }, [key]);
}

/**
 * K11 — give the content the whole screen while reading down a long list, and
 * bring the bar back the moment the user reaches for it by scrolling up.
 *
 * Deliberately asymmetric: hiding waits until a deliberate downward scroll well
 * past the top, showing happens on the first upward movement. A bar that
 * flickered on every twitch would be worse than one that never moved.
 */
export function useNavAutoHide(key: string): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setHidden(false);
    let el: HTMLElement | null = null;
    let last = 0;
    let frame = 0;
    let attempts = 0;

    const onScroll = () => {
      if (!el) return;
      const top = el.scrollTop;
      const delta = top - last;
      if (Math.abs(delta) < 6) return;
      // Near the top there is nothing to gain from hiding, and the bottom of a
      // list is exactly where the bar is needed to move on.
      if (delta > 0 && top > 140) setHidden(true);
      else if (delta < 0) setHidden(false);
      last = top;
    };

    const attach = () => {
      el = scrollRootFor(key);
      if (!el) { if (attempts++ < 12) frame = requestAnimationFrame(attach); return; }
      last = el.scrollTop;
      el.addEventListener('scroll', onScroll, { passive: true });
    };
    frame = requestAnimationFrame(attach);

    return () => {
      cancelAnimationFrame(frame);
      el?.removeEventListener('scroll', onScroll);
    };
  }, [key]);

  return hidden;
}
