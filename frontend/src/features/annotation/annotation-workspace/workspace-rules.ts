/**
 * The workspace's rules about places and pages, without React and without
 * requests (annotation-workspace-open ui-design §左欄, §外框和清單對不對得上).
 */
import type {
  AnnotationWorkspaceData,
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceItemDataPage,
} from "@/api/generated/label-suite.schemas";

/** How many rows of the left column are read at a time. */
export const PAGE_SIZE = 50;

/** How near the end of the loaded rows the reader may come before the next page is read. */
const NEAR = 5;

/** A frame's answer, with the item it was asked about. */
export interface FrameAnswer {
  /** Grows with every answer, so each is judged once. */
  serial: number;
  /** The item of the address when the request was sent. */
  asked: string;
  /** When the request was sent, as `momentNow` gives it. */
  askedAt: number;
  /** What the server said. */
  frame: AnnotationWorkspaceData;
}

/**
 * Names the round something was read in, within a stage of a task; it is never
 * used again. Without a run, such as after going back to draft, it names none.
 */
export function roundOf({
  cycleNo,
  roundNo,
}: Pick<AnnotationWorkspaceData, "cycleNo" | "roundNo">): string {
  return `${String(cycleNo)}/${String(roundNo)}`;
}

let moments = 0;

/** Names this moment; a later one is always greater, which no clock promises. */
export function momentNow(): number {
  moments += 1;
  return moments;
}

/**
 * The frame with one more of his items submitted. One of another round stays as
 * it is; so does one that was asked for after he pressed, for it may have counted
 * the item already.
 *
 * @param answered The frame as it was read.
 * @param round The round of the submission.
 * @param sentAt When it was sent, as {@link momentNow} gives it.
 */
export function withSubmitted(answered: FrameAnswer, round: string, sentAt: number): FrameAnswer {
  const { frame, askedAt } = answered;
  if (roundOf(frame) !== round || askedAt > sentAt) return answered;
  const submittedCount = Math.min(frame.submittedCount + 1, frame.itemCount);
  return { ...answered, frame: { ...frame, submittedCount } };
}

/** The pages of the left column on the screen, first and last, from 0. */
export interface PageRange {
  first: number;
  last: number;
}

/** The page a place is on, from 0. */
export function pageOf(position: number): number {
  return Math.floor((position - 1) / PAGE_SIZE);
}

/** The last page of a share, from 0. */
export function lastPageOf(itemCount: number): number {
  return Math.max(0, pageOf(itemCount));
}

/** The pages of a range, in order. */
export function pagesOf(range: PageRange | null): number[] {
  if (range === null) return [];
  return Array.from({ length: range.last - range.first + 1 }, (_, index) => range.first + index);
}

/**
 * Whether the left column and the frame speak of the same share: the same
 * count, and at the opened item's place the opened item. A place that is not
 * loaded says nothing.
 *
 * @param frame The frame's answer.
 * @param pages The loaded pages.
 */
export function agrees(
  frame: AnnotationWorkspaceData,
  pages: readonly AnnotationWorkspaceItemDataPage[],
): boolean {
  if (pages.some(({ total }) => total !== frame.itemCount)) return false;
  const opened = frame.currentItem;
  if (opened === null) return true;
  const page = pages.find(({ offset }) => offset === pageOf(opened.position) * PAGE_SIZE);
  if (page === undefined) return true;
  const row = page.items.at((opened.position - 1) % PAGE_SIZE);
  return row?.datasetItemId === opened.datasetItemId;
}

/**
 * Whether the item of the address may be asked for: not before the frame, and
 * not when the frame was asked about this very item and opened another one.
 *
 * @param answer The frame on the screen, if any.
 * @param sample The item in the address.
 */
export function mayBeHis(answer: FrameAnswer | undefined, sample: string): boolean {
  if (answer === undefined) return false;
  return answer.asked !== sample || answer.frame.currentItem?.datasetItemId === sample;
}

/** Where an item stands among the loaded rows. */
export interface Standing {
  /** Its row; undefined when it is not loaded. */
  row: AnnotationWorkspaceItemData | undefined;
  /** The item before it, when that is loaded. */
  previous: string | null;
  /** The item after it, when that is loaded. */
  next: string | null;
  /** The ends of the loaded rows it is near to. */
  near: { before: boolean; after: boolean };
}

/**
 * Finds an item among the loaded rows. The left column is the only place the
 * item before and the item after come from.
 *
 * @param rows The loaded rows, in order.
 * @param sample The item in the address.
 */
export function standingOf(rows: readonly AnnotationWorkspaceItemData[], sample: string): Standing {
  const index = rows.findIndex(({ datasetItemId }) => datasetItemId === sample);
  if (index < 0) {
    return { row: undefined, previous: null, next: null, near: { before: false, after: false } };
  }
  return {
    row: rows[index],
    previous: rows[index - 1]?.datasetItemId ?? null,
    next: rows[index + 1]?.datasetItemId ?? null,
    near: { before: index < NEAR, after: rows.length - 1 - index < NEAR },
  };
}
