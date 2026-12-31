/**
 * An address that names a place on the page (leader-rulings ui-design §頁面與路由):
 * the place is scrolled to and takes the focus once what stands there, and above
 * it, was read. That happens once for each arrival; paging or reading again
 * afterwards moves nobody.
 */
import { useEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router";

/**
 * Leads to a place the address names.
 *
 * @param id The id of the place.
 * @param isReady What stands there and above it is drawn.
 * @param target What takes the focus: the heading of the place.
 */
export function useAnchorArrival(
  id: string,
  isReady: boolean,
  target: RefObject<HTMLElement | null>,
): void {
  const { hash, key } = useLocation();
  const arrived = useRef<string | null>(null);
  const isNamed = hash === `#${id}`;
  useEffect(() => {
    if (!isNamed) {
      arrived.current = null;
      return;
    }
    if (!isReady || arrived.current === key) return;
    const isFirst = arrived.current === null;
    arrived.current = key;
    // Tidying the address is no new arrival.
    if (!isFirst) return;
    target.current?.scrollIntoView({ block: "start" });
    target.current?.focus({ preventScroll: true });
  }, [isNamed, isReady, key, target]);
}
