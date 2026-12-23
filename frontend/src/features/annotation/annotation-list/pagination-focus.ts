/**
 * Where focus goes after the page or the page size changed (annotation-list-shell
 * ui-design §響應式與 a11y 焦點): the page button just pressed (a previous or next
 * button that became unavailable leaves the current page's button), or the
 * page size select. The target is remembered in `lib/list-focus` as `page:N`
 * or `limit` and looked up in the page bar of `root` once the page is back.
 */

/** The target for a page change. */
export function pageTarget(page: number): string {
  return `page:${String(page)}`;
}

/** The target for a page size change. */
export const LIMIT_TARGET = "limit";

/**
 * Finds the element a target names inside `root`'s page bar.
 *
 * @param root The list's container.
 * @param target A value of {@link pageTarget} or {@link LIMIT_TARGET}.
 */
export function findPaginationTarget(root: ParentNode | null, target: string): HTMLElement | null {
  if (root === null) return null;
  if (target === LIMIT_TARGET) return root.querySelector<HTMLElement>("nav select");
  if (!target.startsWith("page:")) return null;
  const page = target.slice("page:".length);
  const buttons = root.querySelectorAll<HTMLElement>("nav button");
  return Array.from(buttons).find((button) => button.textContent === page) ?? null;
}

/** A page or page size target only makes sense while the list stays; it is not carried to a later mount. */
export function isSameMountTarget(target: string): boolean {
  return target === LIMIT_TARGET || target.startsWith("page:");
}
