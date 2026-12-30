/**
 * Folds the reads of a project leader's workspace into what each part shows
 * (final-exceptions ui-design §畫面狀態).
 */
import type {
  ExceptionItemData,
  ExceptionWorkspaceData,
} from "@/api/generated/label-suite.schemas";

import { failureOf } from "../../read-failure";
import type { PartFailed, QueueEdge } from "../workspace-model";
import type { Read } from "../workspace-screen";
import type {
  ExceptionQueueState,
  ExceptionScreen,
  ExceptionState,
  ExceptionTitle,
  OpenExceptionWorkspace,
} from "./exception-model";
import { refusalOf, type ExceptionReads } from "./exception-reads";
import { rowsOf } from "./exception-rules";
import type { ExceptionClosure, ExceptionStage } from "./use-exception-stage";

/** Why nothing of the task may be shown: any read says so, but only the frame that the task is gone. */
export function closureOf(stage: ExceptionStage, reads: ExceptionReads): ExceptionClosure | null {
  if (stage.closed !== null) return stage.closed;
  const { frame, item, pages } = reads;
  const all: Read<unknown>[] = [frame, item, ...pages];
  if (all.some((read) => read.isError && failureOf(read.error) === "denied"))
    return { kind: "denied" };
  return frame.isError && failureOf(frame.error) === "notFound" ? { kind: "notFound" } : null;
}

/** The left column: its rows, or why there are none. Without the place of the open one it has failed. */
export function foldQueue(
  { frame, pages }: ExceptionReads,
  lostId: string | null,
  retry: Omit<PartFailed, "kind">,
  reach: (edge: QueueEdge) => void,
): ExceptionQueueState {
  const isBroken = pages.some((page) => page.isError && failureOf(page.error) !== "pending");
  const loaded = pages.flatMap(({ data }) => data?.data ?? []);
  // It may have been found in another way since, such as by reading it again.
  const isLost =
    lostId !== null &&
    !loaded.some(({ items }) => items.some(({ exceptionId }) => exceptionId === lostId));
  if (retry.retrying || isLost || isBroken) return { kind: "failed", ...retry };
  if (frame.data === undefined || loaded.length === 0) return { kind: "loading" };
  return {
    kind: "rows",
    rows: rowsOf(loaded),
    reading: {
      before: pages.at(0)?.data === undefined,
      after: pages.at(-1)?.data === undefined,
    },
    reach,
  };
}

/** What {@link foldException} needs. */
export interface ExceptionParts {
  hasOutputs: boolean;
  isOpen: boolean;
  key: string;
  /** Nothing says where to go instead of it. */
  hasFailed: boolean;
  item: ExceptionReads["item"];
  retry: Omit<PartFailed, "kind">;
}

/** The exception in the middle: the one of the address and never another one. */
export function foldException(parts: ExceptionParts): ExceptionState {
  const { hasOutputs, isOpen, key, hasFailed, item, retry } = parts;
  if (!hasOutputs) return { kind: "incomplete" };
  if (isOpen && !hasFailed) return { kind: "ready", key };
  // One that was refused leads somewhere else, and until it has nothing is said.
  const isBroken = item.isError && refusalOf(item) === null && failureOf(item.error) === "failed";
  return hasFailed || retry.retrying || isBroken
    ? { kind: "failed", ...retry }
    : { kind: "loading" };
}

/** What a row says of the exception before it was read itself. */
export function titleOfRow(row: ExceptionItemData | undefined): ExceptionTitle | null {
  if (row === undefined) return null;
  const { name, code } = row.annotator;
  const isDeleted = name === null;
  return {
    sampleId: row.sampleId,
    annotator: { name, shortCode: isDeleted ? null : code, deletedCode: isDeleted ? code : null },
  };
}

/** What {@link foldScreen} needs. */
export interface ExceptionScreenParts {
  /** The address names a task. */
  isNamed: boolean;
  /** Why nothing of the task may be shown. */
  closed: ExceptionClosure | null;
  frame: ExceptionReads["frame"];
  /** What Retry of the whole page does, and whether one is under way. */
  retry: Omit<PartFailed, "kind">;
  /** The open workspace; null while it is not known where he is. */
  shown:
    | (Omit<
        OpenExceptionWorkspace,
        "kind" | "taskName" | "outputTypes" | "itemNames" | "pendingCount" | "guidelineGroups"
      > & { answer: ExceptionWorkspaceData })
    | null;
}

/** The whole page: why nothing is shown comes first, then the exception, then what is still missing. */
export function foldScreen(parts: ExceptionScreenParts): ExceptionScreen {
  const { isNamed, closed, frame, retry, shown } = parts;
  if (!isNamed) return { kind: "leave", notice: null };
  if (closed !== null) return closed;
  const hasFailed = frame.isError && failureOf(frame.error) === "failed";
  if (retry.retrying || (hasFailed && frame.data === undefined))
    return { kind: "failed", ...retry };
  if (shown === null) return { kind: "loading" };
  const { answer, ...open } = shown;
  const { taskName, outputTypes, itemNames, pendingCount, guidelineGroups } = answer;
  return {
    kind: "open",
    ...open,
    ...{ taskName, outputTypes, itemNames, pendingCount, guidelineGroups },
  };
}
