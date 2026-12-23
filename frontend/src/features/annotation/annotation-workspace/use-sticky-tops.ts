/**
 * Where the workspace's fixed parts stop while the page scrolls
 * (annotation-workspace-open ui-design §排法). The page is scrolled by the
 * window, so the shell can remember how far; the breadcrumb stays under
 * whatever the shell keeps at the top, and the columns under the breadcrumb.
 * The heights are measured: the shell's tab bar grows with its own scrollbar.
 */
import { useLayoutEffect, type RefObject } from "react";

/** The variable that holds how far from the top the breadcrumb stops. */
const TOP = "--ws-top";
/** The variable that holds how far from the top everything under it stops. */
const HEAD = "--ws-head";

/**
 * Writes both distances on the page's root, now and whenever a size changes.
 *
 * @param root The workspace's outermost element; it starts under the shell's bars.
 * @param bar The breadcrumb's bar.
 */
export function useStickyTops(
  root: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const measure = () => {
      if (root.current === null || bar.current === null) return;
      const top = root.current.getBoundingClientRect().top + window.scrollY;
      root.current.style.setProperty(TOP, `${String(top)}px`);
      root.current.style.setProperty(HEAD, `${String(top + bar.current.offsetHeight)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    if (bar.current !== null) observer.observe(bar.current);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [root, bar]);
}
