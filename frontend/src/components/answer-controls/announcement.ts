import { shortened } from "./overlap-refusal";
import { type SourceItem, textAt } from "./source-text";
import type { LabelledSpan } from "./span-rules";

/** Something a control did that a screen reader cannot see; the page words it and says it once. */
export type Announcement =
  | {
      /** A selection waits for a type or a slot. */
      kind: "selected";
      /** Its text, cut when it is long. */
      text: string;
    }
  | {
      /** A mark was added, or an adjusted one took its place; or one was deleted. */
      kind: "added" | "deleted";
      /** Its type. */
      label: string;
      /** Its text, cut when it is long. */
      text: string;
      /** How many there are now. */
      count: number;
      /** How many triples were deleted with it; absent for none. */
      triples?: number;
    }
  | {
      /** A triple was added or deleted. */
      kind: "tripleAdded" | "tripleDeleted";
      /** How many there are now. */
      count: number;
    };

/** Hears of an {@link Announcement}. */
export type Announce = (event: Announcement) => void;

/** That `mark` was added or deleted, which leaves `count`. */
export function markEvent(
  kind: "added" | "deleted",
  mark: LabelledSpan,
  items: readonly SourceItem[],
  count: number,
): Extract<Announcement, { kind: "added" | "deleted" }> {
  return { kind, label: mark.label, text: shortened(textAt(items, mark)), count };
}
