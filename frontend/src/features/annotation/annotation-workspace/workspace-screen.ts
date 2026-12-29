/**
 * Folds the workspace's reads into what each part shows
 * (annotation-workspace-open ui-design §畫面狀態). A part's error comes before
 * its data: what may be out of date is never shown as the latest.
 */
import type {
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceItemDataPage,
} from "@/api/generated/label-suite.schemas";

import { failureOf } from "../read-failure";
import type {
  OpenGuidelines,
  OpenWorkspace,
  PartFailed,
  QuestionState,
  QueueEdge,
  QueueState,
  WorkspaceScreen,
} from "./workspace-model";
import type { ItemReading } from "./annotation-workspace-cache";
import type { Refusal, Stage } from "./use-workspace-stage";
import type { WorkspaceCourse } from "./workspace-course";
import { agrees, standingOf, type FrameAnswer, type Standing } from "./workspace-rules";

/** The part of a query the workspace reads. */
export interface Read<Data> {
  data: Data | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  dataUpdatedAt: number;
  refetch: () => Promise<unknown>;
}

/** The frame's read. */
export type FrameRead = Read<FrameAnswer>;
/** One page's read. */
export type PageRead = Read<{ data: AnnotationWorkspaceItemDataPage }>;
/** The item's read. */
export interface ItemRead extends Read<ItemReading> {
  /** An answer came since the item was put in the address, not only out of the cache. */
  isFetchedAfterMount: boolean;
}

/** A read that is final and is of this language and this item, not one that stands in for it. */
export function isFinal(read: Read<unknown>): boolean {
  return read.data !== undefined && !read.isError && !read.isFetching && !read.isPlaceholderData;
}

/**
 * Whether the item in the address was read since he came to it. Once it was, it
 * stays so for this visit, however often it is read again. Without a connection
 * no read is under way, so what is only cached has to be told apart.
 */
export function wasRead(item: ItemRead, before: boolean): boolean {
  return before || (isFinal(item) && item.isFetchedAfterMount);
}

/** A read that answered `404` and is not under way again. */
export function wasRefused(read: Read<unknown> | undefined): boolean {
  return (
    read !== undefined && read.isError && !read.isFetching && failureOf(read.error) === "notFound"
  );
}

/** Why the task may not be shown: only the frame says it cannot be seen, any read that its cell is closed. */
export function refusalOf(
  stage: Stage,
  frame: FrameRead,
  others: readonly Read<unknown>[],
): Refusal | null {
  if (stage.refusal !== null) return stage.refusal;
  const denied = [frame, ...others].some(
    (read) => read.isError && failureOf(read.error) === "denied",
  );
  if (denied) return "denied";
  return frame.isError && failureOf(frame.error) === "notFound" ? "notFound" : null;
}

/** The loaded pages, in order. */
export function loadedPages(pages: readonly PageRead[]): AnnotationWorkspaceItemDataPage[] {
  return pages.flatMap((page) => (page.data === undefined || page.isError ? [] : [page.data.data]));
}

/** What {@link foldQueue} needs. */
export interface QueueParts {
  /** What is remembered. */
  stage: Stage;
  /** The frame on the screen; the column waits for it. */
  answer: FrameAnswer | undefined;
  /** The pages on the screen. */
  pages: readonly PageRead[];
  /** The frame's last read failed, so nothing more comes of waiting for it. */
  frameFailed: boolean;
  /** What Retry does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
  /** Reads the page at an end. */
  reach: (edge: QueueEdge) => void;
}

/** The left column: its rows, or why there are none. */
export function foldQueue({
  stage,
  answer,
  pages,
  frameFailed,
  retry,
  reach,
}: QueueParts): QueueState {
  const failed = pages.some((page) => page.isError && failureOf(page.error) === "failed");
  if (stage.failedQueue || failed || retry.retrying) return { kind: "failed", ...retry };
  const loaded = loadedPages(pages);
  const resolving = pages.some((page) => page.isError);
  const waiting: QueueState = frameFailed ? { kind: "failed", ...retry } : { kind: "loading" };
  if (answer === undefined || loaded.length === 0 || resolving) return waiting;
  if (!agrees(answer.frame, loaded)) return waiting;
  const rows: AnnotationWorkspaceItemData[] = loaded.flatMap((page) => page.items);
  return {
    kind: "rows",
    rows,
    reading: {
      before: pages.at(0)?.data === undefined,
      after: pages.at(-1)?.data === undefined,
    },
    reach,
  };
}

/** What {@link foldQuestion} needs. */
export interface QuestionParts {
  /** What is remembered. */
  stage: Stage;
  /** The frame on the screen. */
  answer: FrameAnswer;
  /** The item in the address. */
  sample: string;
  /** Its read. */
  item: ItemRead;
  /** It was read since he came to it. */
  isRead: boolean;
  /** What Retry does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
}

/**
 * The question card: the item of the address and never another one. A copy that
 * was read before is drawn at once. One he has not submitted can be answered at
 * once, too: no review can have locked it, and should its round be over, the
 * platform refuses the write and his words stay. One that is submitted waits for
 * its own read, and when that fails, it is a failure (spec 04-02 §作答被鎖住的兩種情況).
 */
export function foldQuestion(parts: QuestionParts): QuestionState {
  const { stage, answer, sample, item, isRead, retry } = parts;
  if (answer.frame.outputTypes.length === 0) return { kind: "incomplete" };
  const failed = item.isError && failureOf(item.error) === "failed";
  const { data } = item;
  const isHeld = !isRead && data?.data.answer.status === "submitted";
  if (stage.failedItem === sample || retry.retrying || (failed && (data === undefined || isHeld))) {
    return { kind: "failed", ...retry };
  }
  if (data === undefined || (item.isError && !failed)) return { kind: "loading" };
  const { outputTypes, itemNames } = answer.frame;
  return { kind: "ready", reading: data, outputTypes, itemNames, confirmed: isFinal(item), isHeld };
}

/**
 * The two ways to move. A press starts from where the reader is by now, not
 * from what is drawn: several presses may come before the page is drawn again.
 *
 * @param course Knows the item he is at.
 * @param queue The left column; without its rows there is nowhere to go.
 * @param replace Puts an item in the address.
 */
export function movesOf(
  course: WorkspaceCourse,
  queue: QueueState,
  replace: (datasetItemId: string) => void,
): Pick<OpenWorkspace, "step" | "pick"> {
  const rows = queue.kind === "rows" ? queue.rows : [];
  const place = (id: string) => rows.findIndex((row) => row.datasetItemId === id);
  const pick = (datasetItemId: string) => {
    if (datasetItemId === course.sample || place(datasetItemId) < 0) return;
    course.onMoved(datasetItemId, place(datasetItemId) < place(course.sample) ? -1 : 1);
    replace(datasetItemId);
  };
  return {
    pick,
    step: (by) => {
      const from = standingOf(rows, course.sample);
      const to = by === 1 ? from.next : from.previous;
      if (to !== null) pick(to);
    },
  };
}

/** What {@link foldOpen} puts together. */
export interface OpenParts extends Pick<
  OpenWorkspace,
  "runType" | "sample" | "question" | "queue"
> {
  /** The frame on the screen. */
  answer: FrameAnswer;
  /** Where the item stands among the rows; null without rows. */
  standing: Standing | null;
  /** The two ways to move. */
  moves: Pick<OpenWorkspace, "step" | "pick">;
  /** What a file that cannot be read may ask for. */
  files: Pick<OpenGuidelines, "scope" | "recheck" | "deny">;
}

/** The open workspace. The place is the row's own; before the rows are there, the frame's for this item. */
export function foldOpen({ answer, standing, moves, files, ...parts }: OpenParts): OpenWorkspace {
  const { currentItem, taskName, itemCount, submittedCount, guidelineText } = answer.frame;
  const opened = currentItem?.datasetItemId === parts.sample ? currentItem.position : null;
  return {
    kind: "open",
    ...parts,
    ...moves,
    taskName,
    itemCount,
    submittedCount,
    guidelineText,
    guidelines: {
      ...files,
      guidelineId: answer.frame.guidelineId,
      text: guidelineText,
      files: answer.frame.guidelineFiles,
      isConfirmationRequired: answer.frame.guidelineConfirmationRequired,
    },
    position: standing?.row?.position ?? opened,
    previous: standing?.previous ?? null,
    next: standing?.next ?? null,
  };
}

/** What {@link foldScreen} needs. */
export interface ScreenParts {
  /** Why nothing of the task is shown, when the address or a read says so. */
  closed: "leave" | Refusal | null;
  /** The frame's read. */
  frame: FrameRead;
  /** What Retry of the whole page does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
  /** Folds the open workspace out of the frame. */
  open: (answer: FrameAnswer) => OpenWorkspace;
}

/**
 * The whole page: an error comes before what may be out of date, unless the
 * question is drawn and may be being answered.
 */
export function foldScreen({ closed, frame, retry, open }: ScreenParts): WorkspaceScreen {
  if (closed !== null) return { kind: closed };
  const failed = frame.isError && failureOf(frame.error) === "failed";
  const failure: WorkspaceScreen = { kind: "failed", ...retry };
  if (retry.retrying || (failed && frame.data === undefined)) return failure;
  if (frame.data === undefined) return { kind: "loading" };
  // Nothing of the stage is his.
  if (frame.data.frame.currentItem === null) return failed ? failure : { kind: "leave" };
  const opened = open(frame.data);
  return failed && opened.question.kind !== "ready" ? failure : opened;
}
