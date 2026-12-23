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
  return (
    target === LIMIT_TARGET ||
    target === TABLE_TARGET ||
    target === FIRST_LINK_TARGET ||
    target === RETRY_TITLE_TARGET ||
    target.startsWith("page:")
  );
}

/** The task's name on the information card: after a successful retry of the whole page. */
export const TITLE_TARGET = "title";

/** The task's name after a retry of the whole page; it belongs to this mount only. */
export const RETRY_TITLE_TARGET = "retry-title";

/** The list's table region: after a retry of the list alone, and after clearing the filter. */
export const TABLE_TARGET = "table";

/** The first link of the picker, or the way back when it is empty: after a successful retry. */
export const FIRST_LINK_TARGET = "first-link";

/** 「快速審核」, asked back after the address changed. */
export const QUICK_REVIEW_TARGET = "quick-review";

/** The targets the list card serves: the page bar and the table. */
export function isListCardTarget(target: string): boolean {
  return target === LIMIT_TARGET || target === TABLE_TARGET || target.startsWith("page:");
}

/** The targets the picker serves. */
export function isPickerTarget(target: string): boolean {
  return target === LIMIT_TARGET || target === FIRST_LINK_TARGET || target.startsWith("page:");
}

/** The targets the information card serves. */
export function isInfoCardTarget(target: string): boolean {
  return target === TITLE_TARGET || target === RETRY_TITLE_TARGET || target === QUICK_REVIEW_TARGET;
}

/** Finds the list card's element for a target: the page bar's, or the table region. */
export function findListCardTarget(root: ParentNode | null, target: string): HTMLElement | null {
  if (target === TABLE_TARGET)
    return root?.querySelector<HTMLElement>("[data-slot=data-table]") ?? null;
  return findPaginationTarget(root, target);
}
