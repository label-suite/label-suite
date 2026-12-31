/**
 * An address that names a place on the page (leader-rulings ui-design §頁面與路由):
 * the place is scrolled to and takes the focus once what stands there was read, and
 * the list above it. What is in that list comes later and has a height of its own,
 * so the place is kept in view while the page still changes, until the first sign
 * that he goes on by himself. That happens once for each arrival; paging or reading
 * again afterwards moves nobody.
 */
import { useEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router";

/** What somebody does who goes on by himself. */
const SIGNS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Brings an element to the top of the window, and again whenever the page gets
 * another height, until he scrolls, presses anything or has the focus elsewhere.
 *
 * @returns Ends it.
 */
function keepInView(target: HTMLElement): () => void {
  const topOf = () => target.getBoundingClientRect().top;
  const heightOfPage = () => document.documentElement.scrollHeight;
  let place = { scrollY: 0, top: 0, height: 0 };
  /** Where it stood before the browser moved it up from the end of a page that got shorter. */
  let stoodAt: number | null = null;
  /** The browser has done that now: nothing else ends at the new end of a shorter page. */
  const isMovedUp = () => {
    const height = heightOfPage();
    const isAtEnd = Math.abs(height - window.innerHeight - window.scrollY) <= 1;
    return height < place.height && window.scrollY < place.scrollY && isAtEnd;
  };
  const show = () => {
    if (isMovedUp()) stoodAt = place.scrollY;
    target.scrollIntoView({ block: "start" });
    place = { scrollY: window.scrollY, top: topOf(), height: heightOfPage() };
    if (stoodAt !== null && place.scrollY >= stoodAt) stoodAt = null;
  };
  const follow = () => {
    if (document.activeElement === target) show();
    else stop();
  };
  const noteScroll = () => {
    // Where it was put, or where the browser held it while something above it grew: not his.
    if (window.scrollY === place.scrollY || Math.abs(topOf() - place.top) <= 1) return;
    // The browser moved it up, or back to where it stood once the page is longer again; the
    // observer follows. Any other scroll may be his, whatever the height of the page does:
    // assistive technology has no wheel and no key.
    if (isMovedUp() || window.scrollY === stoodAt) return;
    stop();
  };
  // The shell puts back where the tab was left in the frame after the page is shown: that
  // is undone, and only what comes later can be his.
  const frame = requestAnimationFrame(() => {
    if (document.activeElement !== target) {
      stop();
      return;
    }
    if (window.scrollY !== place.scrollY) show();
    window.addEventListener("scroll", noteScroll, { passive: true });
  });
  const noteFocus = () => {
    // While another window has the focus, this page keeps its own for him.
    if (document.hasFocus()) stop();
  };
  const observer = new ResizeObserver(follow);
  const stop = () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", noteScroll);
    target.removeEventListener("focusout", noteFocus);
    for (const sign of SIGNS) window.removeEventListener(sign, stop, true);
  };
  show();
  observer.observe(document.body);
  target.addEventListener("focusout", noteFocus);
  for (const sign of SIGNS) window.addEventListener(sign, stop, { capture: true, passive: true });
  return stop;
}

/**
 * Leads to a place the address names.
 *
 * @param id The id of the place.
 * @param isReady What stands there and the list above it were read.
 * @param target What takes the focus: the heading of the place.
 */
export function useAnchorArrival(
  id: string,
  isReady: boolean,
  target: RefObject<HTMLElement | null>,
): void {
  const { hash, key } = useLocation();
  const arrived = useRef<string | null>(null);
  const leave = useRef<() => void>(() => undefined);
  const isNamed = hash === `#${id}`;
  useEffect(() => {
    if (!isNamed) {
      arrived.current = null;
      leave.current();
      return;
    }
    if (!isReady || arrived.current === key) return;
    const isFirst = arrived.current === null;
    arrived.current = key;
    // Tidying the address is no new arrival.
    if (!isFirst || target.current === null) return;
    target.current.focus({ preventScroll: true });
    leave.current = keepInView(target.current);
  }, [isNamed, isReady, key, target]);
  useEffect(
    () => () => {
      leave.current();
      // Drawn again, as the development build does, it arrives again.
      arrived.current = null;
    },
    [],
  );
}
