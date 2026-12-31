/** Where the focus goes on a unit that can be reviewed (annotation-review-submission ui-design §操作列). */
import type { BlockedReview } from "./use-review-submit";

const CONTROL =
  "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']";

/**
 * Takes the focus to the first output type that keeps the review from going
 * out, as it stands on the page: to its decisions when none is made, else to
 * its correction. Nothing is marked red.
 *
 * @param area The column with the cards.
 * @param blocked What keeps it.
 */
export function focusBlocked(area: HTMLElement | null, { reason, keys }: BlockedReview): void {
  const part = reason === "undecided" ? "decision" : "correction";
  const parts = [...(area?.querySelectorAll<HTMLElement>(`[data-review-part=${part}]`) ?? [])];
  const isBlocked = ({ dataset }: HTMLElement) =>
    (dataset.outputs ?? "").split(" ").some((key) => keys.includes(key));
  parts.find(isBlocked)?.querySelector<HTMLElement>(CONTROL)?.focus();
}

/**
 * Takes the focus to an item that keeps a ruling from going out: to what is
 * chosen of it, or to the first of its choices.
 *
 * @param area The column with the card.
 * @param item Which item, from 0.
 */
export function focusRuling(area: HTMLElement | null, item: number): void {
  const row = area?.querySelector(`[data-ruling-item="${String(item)}"]`);
  const button =
    row?.querySelector<HTMLElement>("button[aria-pressed=true]") ??
    row?.querySelector<HTMLElement>("button");
  button?.focus();
}
