/**
 * Folds the reads of the reviewer's workspace into what each part shows
 * (annotation-review-unit ui-design §畫面狀態). A part's error comes before its
 * data, but a unit that is open stays as it is whatever a later read says.
 */
import type { ReviewWorkspaceUnitDataPage } from "@/api/generated/label-suite.schemas";
import { isApiError } from "@/api/api-error";

import { failureOf } from "../../read-failure";
import type { PartFailed, QueueEdge } from "../workspace-model";
import type { Read } from "../workspace-screen";
import type { OpenReviewWorkspace, ReviewScreen, UnitQueueState, UnitState } from "./review-model";
import type { ReviewFrameAnswer, ReviewFrameRead, UnitPageRead, UnitRead } from "./review-reads";
import { agreesWithFrame, type UnitPlace, type UnitStanding } from "./review-rules";
import type { ReviewClosure, ReviewStage } from "./use-review-stage";

/** The platform's code for an item he has to annotate himself first. */
export const OWN_ITEM_PENDING = "REVIEW_OWN_ITEM_PENDING";

/** Whether a read was refused because he has to annotate the item himself first. */
function isOwed({ isError, error }: Read<unknown>): boolean {
  return isError && isApiError(error) && error.code === OWN_ITEM_PENDING;
}

/** Why nothing of the task may be shown: any read says so, but only the frame that the task is gone. */
export function closureOf(
  stage: ReviewStage,
  frame: ReviewFrameRead,
  unit: UnitRead,
  pages: readonly UnitPageRead[],
): ReviewClosure | null {
  if (stage.closed !== null) return stage.closed;
  const reads: Read<unknown>[] = [frame, unit, ...pages];
  if (reads.some((read) => read.isError && failureOf(read.error) === "denied")) return "denied";
  if (isOwed(frame) || isOwed(unit)) return "owed";
  return frame.isError && failureOf(frame.error) === "notFound" ? "notFound" : null;
}

/** The loaded pages, in order. */
export function loadedUnitPages(pages: readonly UnitPageRead[]): ReviewWorkspaceUnitDataPage[] {
  return pages.flatMap((page) => (page.data === undefined || page.isError ? [] : [page.data.data]));
}

/** What {@link foldUnits} needs. */
export interface UnitQueueParts {
  /** The left column's reading again was used up. */
  hasFailed: boolean;
  /** The frame on the screen; the column waits for it. */
  answer: ReviewFrameAnswer | undefined;
  /** The pages on the screen. */
  pages: readonly UnitPageRead[];
  /** What Retry does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
  /** Reads the page at an end. */
  reach: (edge: QueueEdge) => void;
}

/** The left column: its rows, or why there are none. */
export function foldUnits({
  hasFailed,
  answer,
  pages,
  retry,
  reach,
}: UnitQueueParts): UnitQueueState {
  const failed = pages.some((page) => page.isError && failureOf(page.error) === "failed");
  if (hasFailed || failed || retry.retrying) return { kind: "failed", ...retry };
  const loaded = loadedUnitPages(pages);
  const isRefused = pages.some((page) => page.isError);
  if (answer === undefined || loaded.length === 0 || isRefused) return { kind: "loading" };
  if (!agreesWithFrame(answer.frame, loaded)) return { kind: "loading" };
  return {
    kind: "rows",
    rows: loaded.flatMap((page) => page.items),
    reading: {
      before: pages.at(0)?.data === undefined,
      after: pages.at(-1)?.data === undefined,
    },
    reach,
  };
}

/** What {@link foldUnit} needs. */
export interface UnitParts {
  /** The frame on the screen. */
  answer: ReviewFrameAnswer;
  /** Where he is. */
  place: UnitPlace;
  /** The key of what is kept of the unit. */
  reviewKey: string;
  /** What is kept is of this opening and of these settings. */
  isOpen: boolean;
  /** Its read. */
  unit: UnitRead;
  /** Its reading again was used up. */
  hasFailed: boolean;
  /** What Retry does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
}

/** The unit in the middle: the one of the address and never another one. */
export function foldUnit(parts: UnitParts): UnitState {
  const { answer, place, reviewKey, isOpen, unit, hasFailed, retry } = parts;
  if (place.unitId === null) return { kind: "empty", branch: place.branch ?? "empty" };
  if (answer.frame.outputTypes.length === 0) return { kind: "incomplete" };
  const failed = unit.isError && failureOf(unit.error) === "failed";
  if (hasFailed || (!isOpen && (retry.retrying || failed))) return { kind: "failed", ...retry };
  return isOpen ? { kind: "ready", key: reviewKey } : { kind: "loading" };
}

/** What {@link openScreen} puts together. */
export interface OpenParts extends Pick<
  OpenReviewWorkspace,
  "runType" | "unit" | "queue" | "step" | "pick" | "guidelines"
> {
  answer: ReviewFrameAnswer;
  place: UnitPlace;
  standing: UnitStanding;
}

/** The open workspace. */
function openScreen({ answer, place, standing, ...parts }: OpenParts): OpenReviewWorkspace {
  const { frame } = answer;
  return {
    kind: "open",
    ...parts,
    taskName: frame.taskName,
    roundNo: frame.roundNo,
    outputTypes: frame.outputTypes,
    itemNames: frame.itemNames,
    unitCount: frame.unitCount,
    submittedCount: frame.submittedCount,
    guidelineGroups: frame.guidelineGroups,
    title: { sampleId: place.sampleId, annotator: place.annotator },
    unitId: place.unitId,
    canGoBack: standing.previous !== null,
    canGoOn: standing.next !== null,
  };
}

/** What {@link foldReviewScreen} needs. */
export interface ReviewScreenParts {
  /** The address names a task and an item. */
  isNamed: boolean;
  /** Why nothing of the task may be shown. */
  closed: ReviewClosure | null;
  /** The frame's read. */
  frame: ReviewFrameRead;
  /** What Retry of the whole page does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
  /** The frame was asked about this very address, and nothing is under way. */
  isSettled: boolean;
  /** The open workspace; null while it is not known where he is. */
  shown: OpenParts | null;
}

/** The whole page: why nothing is shown comes first, then the unit, then what is still missing. */
export function foldReviewScreen(parts: ReviewScreenParts): ReviewScreen {
  const { isNamed, closed, frame, retry, isSettled, shown } = parts;
  if (!isNamed) return { kind: "leave", notice: null };
  if (closed === "owed") return { kind: "leave", notice: "own_annotation_first" };
  if (closed === "finished") return { kind: "leave", notice: "no_actionable_review" };
  if (closed !== null) return { kind: closed };
  const failure: ReviewScreen = { kind: "failed", ...retry };
  const failed = frame.isError && failureOf(frame.error) === "failed";
  if (retry.retrying || (failed && (frame.data === undefined || shown === null))) return failure;
  if (shown !== null) return openScreen(shown);
  // Without a place, the frame has said that nothing is his, or is still to be asked.
  return isSettled ? { kind: "leave", notice: null } : { kind: "loading" };
}
