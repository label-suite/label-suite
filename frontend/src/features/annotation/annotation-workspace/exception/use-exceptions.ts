/**
 * The one entry of a project leader's workspace into what it reads and holds
 * (final-exceptions ui-design §例外處置): the address, the three reads and what
 * they are folded into.
 */
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type {
  ExceptionItemData,
  ExceptionWorkspaceData,
} from "@/api/generated/label-suite.schemas";
import type { ExceptionAddress } from "@/lib/annotation-address";

import { failureOf } from "../../read-failure";
import { scopeOf, type WorkspaceScope } from "../annotation-workspace-cache";
import { answeringKey } from "../answering/answering-key";
import { reviewerGuidelines } from "../review/review-guidelines";
import type { WorkspacePage } from "../submission/use-answer-writes";
import { useRecheck } from "../use-recheck";
import type { PartFailed, QueueEdge } from "../workspace-model";
import { lastPageOf, pagesOf, type PageRange } from "../workspace-rules";
import type { ExceptionScreen } from "./exception-model";
import {
  refusalOf,
  useExceptionFrameRead,
  useExceptionPageReads,
  useExceptionRead,
  type ExceptionPageRead,
  type ExceptionReads,
} from "./exception-reads";
import { exceptionStanding } from "./exception-rules";
import { closureOf, foldException, foldQueue, foldScreen, titleOfRow } from "./exception-screen";
import {
  exceptionKeyOf,
  getException,
  isOpenException,
  subscribeUnsavedExceptions,
} from "./unsaved-exceptions";
import { useExceptionAddress } from "./use-exception-address";
import { useExceptionSubmit } from "./use-exception-submit";
import { useExceptionEvents } from "./use-exception-events";
import {
  isLost,
  useExceptionStage,
  type ChangeExceptionStage,
  type ExceptionStage,
} from "./use-exception-stage";

/** Everything the page and its view draw from. */
export interface ExceptionWorkspaceModel {
  /** What the address names; null without a task. */
  task: ExceptionAddress | null;
  /** What the page draws. */
  screen: ExceptionScreen;
  /** Confirms the decision on the open one, or tells what keeps it and calls the caller. */
  confirm: (onBlocked: () => void) => void;
}

/** Stands in for a scope when the address names nothing to read. */
const NO_SCOPE: WorkspaceScope = { taskId: "", role: "project_leader", runType: "dry_run" };
/** Stands in for a page that keeps nothing and shows no notices. */
const NO_PAGE: WorkspacePage = { tabId: "", notify: () => undefined };

/** Stands in for the settings while the frame is not there. */
const NOTHING_SET: Pick<ExceptionWorkspaceData, "outputTypes" | "itemNames"> = {
  outputTypes: [],
  itemNames: [],
};

/** What the address's reads belong to. */
function useScope(task: ExceptionAddress | null): WorkspaceScope {
  const { taskId = null, runType = "dry_run" } = task ?? {};
  return useMemo(
    () => (taskId === null ? NO_SCOPE : scopeOf({ taskId, runType, role: "project_leader" })),
    [taskId, runType],
  );
}

/** The parts Retry is under way for. */
type RetryPart = "frame" | "item" | "queue";

/** Retry of each part. */
function useRetries(change: ChangeExceptionStage, { frame, item, pages }: ExceptionReads) {
  const [retrying, setRetrying] = useState<RetryPart | null>(null);
  const part = (name: RetryPart, read: () => Promise<unknown>): Omit<PartFailed, "kind"> => ({
    retrying: retrying === name,
    retry: () => {
      change(() => ({ failed: null, lost: null }));
      setRetrying(name);
      void read().finally(() => {
        setRetrying((now) => (now === name ? null : now));
      });
    },
  });
  return {
    frame: part("frame", () => frame.refetch()),
    item: part("item", () => item.refetch()),
    queue: part("queue", () => Promise.all(pages.map((page) => page.refetch()))),
  };
}

/** Reads the page at an end of the left column, on demand and before he gets there. */
function useReach(
  pages: readonly ExceptionPageRead[],
  count: number,
  change: ChangeExceptionStage,
) {
  const last = lastPageOf(count);
  const isReadingFirst = pages.at(0)?.data === undefined;
  const isReadingLast = pages.at(-1)?.data === undefined;
  return useCallback(
    (edge: QueueEdge) => {
      change(({ range }) => {
        if (range === null) return {};
        if (edge === "before" && range.first > 0 && !isReadingFirst)
          return { range: { ...range, first: range.first - 1 } };
        if (edge === "after" && range.last < last && !isReadingLast)
          return { range: { ...range, last: range.last + 1 } };
        return {};
      });
    },
    [change, last, isReadingFirst, isReadingLast],
  );
}

/** The pages that still exist: what is settled makes the list shorter. */
function within(range: PageRange | null, count: number | undefined): PageRange | null {
  if (range === null || count === undefined) return range;
  const last = lastPageOf(count);
  return { first: Math.min(range.first, last), last: Math.min(range.last, last) };
}

/** What the address names, and the way to another exception. */
function usePlace(change: ChangeExceptionStage, address: ReturnType<typeof useExceptionAddress>) {
  const { task, replace } = address;
  const exceptionId = task?.exceptionId ?? null;
  /** Where he will be: a press may come before the page is drawn again. */
  const at = useRef(exceptionId);
  const seen = useRef(exceptionId);
  if (seen.current !== exceptionId) {
    seen.current = exceptionId;
    at.current = exceptionId;
  }
  const go = (to: string) => {
    if (to === at.current) return;
    // A number that is still being typed counts once its field is left, and a key leaves none.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    at.current = to;
    change(() => ({ failed: null }));
    replace(to);
  };
  const step = (rows: readonly ExceptionItemData[], place: number | null, by: -1 | 1) => {
    const from = exceptionStanding(rows, at.current, at.current === exceptionId ? place : null);
    const to = by === 1 ? from.next : from.previous;
    if (to !== null) go(to);
  };
  return { exceptionId, go, step };
}

/** What names the snapshot of the exception he is at, and whether it is open. */
function useSnapshot(
  { tabId }: WorkspacePage,
  { taskId, runType }: WorkspaceScope,
  { outputTypes, itemNames }: typeof NOTHING_SET,
  exceptionId: string | null,
) {
  const key = exceptionKeyOf({ tabId, taskId, runType, exceptionId: exceptionId ?? "" });
  const settings = useMemo(
    () => answeringKey("", outputTypes, itemNames),
    [outputTypes, itemNames],
  );
  const isOpen = useSyncExternalStore(
    subscribeUnsavedExceptions,
    () => isOpenException(key) && getException(key)?.settings === settings,
  );
  return { key, settings, isOpen };
}

/** Reads the open exception again when he asks; when it cannot be read he is told, and it stays. */
function useReload(item: ExceptionReads["item"], { notify }: WorkspacePage) {
  const { t } = useTranslation("annotationWorkspace");
  const [isReloading, setIsReloading] = useState(false);
  const reload = () => {
    setIsReloading(true);
    void item.refetch().then((read) => {
      setIsReloading(false);
      const { isError, error } = read as Pick<ExceptionReads["item"], "isError" | "error">;
      const isBroken =
        isError && failureOf(error) === "failed" && refusalOf({ ...item, isError, error }) === null;
      if (isBroken) notify({ variant: "error", message: t("question.loadError") });
    });
  };
  return { reload, isReloading };
}

/** The three reads for the address, with the rows of the left column. */
function useReads(scope: WorkspaceScope, stage: ExceptionStage, exceptionId: string | null) {
  const { i18n } = useTranslation("annotationWorkspace");
  const enabled = scope !== NO_SCOPE && stage.closed === null;
  const options = { scope, language: i18n.language, enabled };
  const frame = useExceptionFrameRead(options);
  const count = frame.data?.frame.pendingCount;
  const pages = useExceptionPageReads(options, pagesOf(within(stage.range, count)));
  const item = useExceptionRead(options, exceptionId);
  const reads: ExceptionReads = { frame, item, pages };
  return { reads, language: i18n.language, answer: frame.data?.frame };
}

/**
 * Reads the workspace for the address and folds the reads into one screen.
 *
 * @param page The workspace tab and the way to show a notice.
 */
export function useExceptions(page: WorkspacePage = NO_PAGE): ExceptionWorkspaceModel {
  const address = useExceptionAddress();
  const { task } = address;
  const scope = useScope(task);
  const [stage, change] = useExceptionStage(scope);
  const { exceptionId, go, step } = usePlace(change, address);
  const { reads, language, answer } = useReads(scope, stage, exceptionId);
  const closed = task === null ? null : closureOf(stage, reads);
  const retries = useRetries(change, reads);
  const reach = useReach(reads.pages, answer?.pendingCount ?? 0, change);
  const queue = foldQueue(reads, isLost(stage, exceptionId), retries.queue, reach);
  const rows = queue.kind === "rows" ? queue.rows : [];
  const row = rows.find((each) => each.exceptionId === exceptionId);
  const snapshot = useSnapshot(page, scope, answer ?? NOTHING_SET, exceptionId);
  const { key, isOpen } = snapshot;
  const content = isOpen ? getException(key)?.content : undefined;
  // One that is only missing is looked for: the place it had is not one among the rows of now.
  const place = stage.settled === exceptionId ? (content?.position ?? null) : null;
  const standing = exceptionStanding(rows, exceptionId, place);
  const close = useExceptionEvents({
    ...{ scope, language, ...page, ...snapshot, stage, change, reads, closed, exceptionId },
    ...{ isListed: row !== undefined, standing, reach, go },
  });
  const { reload, isReloading } = useReload(reads.item, page);
  const confirm = useExceptionSubmit({
    ...{ scope, key, isOpen, page },
    ports: { go, close, reread: () => void reads.item.refetch() },
  });
  const recheck = useRecheck(scope, language, reads.frame.refetch);
  const deny = () => {
    close({ kind: "denied" });
  };

  const shown =
    answer === undefined || exceptionId === null
      ? null
      : {
          ...{ answer, exceptionId, queue, runType: scope.runType },
          title: content ?? titleOfRow(row),
          guidelines: reviewerGuidelines(scope, answer.guidelineId, { recheck, deny }),
          exception: foldException({
            ...{ isOpen, key, item: reads.item, retry: retries.item },
            hasOutputs: answer.outputTypes.length > 0,
            hasFailed: stage.failed === exceptionId,
          }),
          canGoBack: standing.previous !== null,
          canGoOn: standing.next !== null,
          step: (by: -1 | 1) => {
            step(rows, place, by);
          },
          ...{ pick: go, reload, isReloading },
        };
  const screen = foldScreen({
    ...{ isNamed: task !== null, closed, frame: reads.frame, retry: retries.frame, shown },
  });
  return { task, screen, confirm };
}
