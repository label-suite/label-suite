/**
 * The reviewer's reads and what the page draws from them (annotation-review-unit
 * ui-design §資料來源, §頁面與路由; api-contract §錯誤, §一個單位在畫面上是一份快照):
 *
 * - The address decides which unit is shown. A move changes the item and the
 *   annotator in it at once; the unit is a skeleton until its own answer is
 *   there, so another one's answer never stands under a new name.
 * - A unit that is open is drawn from its snapshot. What is read of it later
 *   only says whether it still is in the same branch.
 * - Once nothing may be shown any more, nothing that was read or kept stays, in
 *   either language, until the page is entered again.
 */
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { TaskAddress } from "@/lib/annotation-address";

import { scopeOf, type WorkspaceScope } from "../annotation-workspace-cache";
import { answeringKey } from "../answering/answering-key";
import type { WorkspacePage } from "../submission/use-answer-writes";
import { useRecheck } from "../use-recheck";
import { useWorkspaceAddress } from "../use-workspace-address";
import type { PartFailed, QueueEdge } from "../workspace-model";
import { lastPageOf, pagesOf } from "../workspace-rules";
import { isFinal } from "../workspace-screen";
import { useArbitrationSubmit } from "./arbitration/use-arbitration-submit";
import { reviewerGuidelines } from "./review-guidelines";
import type {
  DraftOutcomes,
  OpenReviewWorkspace,
  ReviewScreen,
  UnitQueueState,
} from "./review-model";
import type { NextUnit } from "./review-ports";
import {
  useReviewFrameRead,
  useUnitPageReads,
  useUnitRead,
  type ReviewFrameAnswer,
  type ReviewReads,
  type UnitPageRead,
  type WantedUnit,
} from "./review-reads";
import {
  addressOf,
  isSameUnit,
  placeNow,
  placeOfRow,
  unitStanding,
  type UnitPlace,
} from "./review-rules";
import { closureOf, foldReviewScreen, foldUnit, foldUnits } from "./review-screen";
import { getReview, isOpenReview, reviewKey, subscribeUnsavedReviews } from "./unsaved-reviews";
import { useDecisionDraft } from "./use-decision-draft";
import { useReviewEvents } from "./use-review-events";
import { useReviewPorts, type LedTo } from "./use-review-ports";
import { useReviewSubmit, type BlockedReview } from "./use-review-submit";
import { useReviewStage, type ChangeReviewStage, type ReviewStage } from "./use-review-stage";

/** Everything the page and its view draw from. */
export interface ReviewWorkspaceModel {
  /** The task, the stage and the list's view states of the address; null without a task. */
  task: TaskAddress | null;
  /** What the page draws. */
  screen: ReviewScreen;
  /** What a refused save does with the workspace. */
  outcomes: DraftOutcomes;
  /** Saves a reason that is being written at once: he left its field. */
  flush: () => void;
  /** Sends the review of the open unit, or tells what keeps it and gives that to the caller. */
  submit: (onBlocked: (blocked: BlockedReview) => void) => void;
  /** Sends the ruling on the open unit, or gives the first item that keeps it to the caller. */
  rule: (onBlocked: (item: number) => void) => void;
  /** The unit his last review led to, or left him with, for the focus; null before one. */
  ledTo: LedTo | null;
}

/** Stands in for a scope when the address names nothing to read. */
const NO_SCOPE: WorkspaceScope = { taskId: "", role: "reviewer", runType: "dry_run" };
const NO_ROWS: Extract<UnitQueueState, { kind: "rows" }>["rows"] = [];

/** Stands in for the settings while the frame is not there. */
const NOTHING_SET: Pick<ReviewFrameAnswer["frame"], "outputTypes" | "itemNames"> = {
  outputTypes: [],
  itemNames: [],
};

/** The parts Retry is under way for. */
type RetryPart = "frame" | "unit" | "queue";

/** Retry of each part: it lifts what was used up and reads the part again. */
function useRetries(stage: ReviewStage, change: ChangeReviewStage, reads: ReviewReads) {
  const [retrying, setRetrying] = useState<RetryPart | null>(null);
  const part = (name: RetryPart, read: () => Promise<unknown>): Omit<PartFailed, "kind"> => ({
    retrying: retrying === name,
    retry: () => {
      Object.assign(stage.may, { unit: true, queue: true, frame: true });
      change(() => ({ failedUnit: null, failedQueue: false }));
      setRetrying(name);
      void read().finally(() => {
        setRetrying((now) => (now === name ? null : now));
      });
    },
  });
  const { frame, unit, pages } = reads;
  const broken = pages.filter((page) => page.isError);
  return {
    frame: part("frame", () => frame.refetch()),
    unit: part("unit", () => unit.refetch()),
    queue: part("queue", async () => {
      if (broken.length === 0) await frame.refetch();
      await Promise.all((broken.length > 0 ? broken : pages).map((page) => page.refetch()));
    }),
  };
}

/** Reads the page at an end of the left column, on demand and before he gets there. */
function useReach(
  answer: ReviewFrameAnswer | undefined,
  pages: readonly UnitPageRead[],
  change: ChangeReviewStage,
): (edge: QueueEdge) => void {
  const last = lastPageOf(answer?.frame.unitCount ?? 0);
  const readingFirst = pages.at(0)?.data === undefined;
  const readingLast = pages.at(-1)?.data === undefined;
  return useCallback(
    (edge) => {
      change(({ range }) => {
        if (range === null) return {};
        if (edge === "before" && range.first > 0 && !readingFirst)
          return { range: { ...range, first: range.first - 1 } };
        if (edge === "after" && range.last < last && !readingLast)
          return { range: { ...range, last: range.last + 1 } };
        return {};
      });
    },
    [change, last, readingFirst, readingLast],
  );
}

/** The ways to move. A press starts from where he is by now: several may come before the page is drawn again. */
function movesOf(
  queue: UnitQueueState,
  at: { current: UnitPlace | null },
  go: (place: UnitPlace) => void,
): Pick<OpenReviewWorkspace, "step" | "pick"> {
  const rows = queue.kind === "rows" ? queue.rows : NO_ROWS;
  return {
    pick: (unitId) => {
      const row = rows.find((each) => each.unitId === unitId);
      if (row !== undefined && !row.blocked && unitId !== at.current?.unitId) go(placeOfRow(row));
    },
    step: (by) => {
      const from = unitStanding(rows, at.current?.unitId ?? null);
      const row = by === 1 ? from.next : from.previous;
      if (row !== null) go(placeOfRow(row));
    },
  };
}

const isUnit =
  ({ unitId }: NextUnit) =>
  (row: { unitId: string }) =>
    row.unitId === unitId;

/** Whether what is kept of a unit is of this opening and of these settings. */
function useIsOpen(key: string, settings: string): boolean {
  return useSyncExternalStore(
    subscribeUnsavedReviews,
    () => isOpenReview(key) && getReview(key)?.settings === settings,
  );
}

/** Stands in for a page that keeps nothing and shows no notices. */
const NO_PAGE: WorkspacePage = { tabId: "", notify: () => undefined };

/** What the address names, and the reads for it. */
function useReads(stage: ReviewStage) {
  const { i18n } = useTranslation("annotationWorkspace");
  const { task, sample, replaceUnit } = useWorkspaceAddress();
  const scope = useMemo(() => (task === null ? NO_SCOPE : scopeOf(task)), [task]);
  const wanted = useMemo<WantedUnit>(
    () => ({ datasetItemId: sample ?? "", annotatorId: task?.annotatorId ?? null }),
    [sample, task?.annotatorId],
  );
  /** What the address will name: a move is there before the address is. */
  const latest = useRef(wanted);
  const seen = useRef(wanted);
  if (seen.current !== wanted) {
    seen.current = wanted;
    latest.current = wanted;
  }
  const isNamed = task !== null && sample !== null;
  const enabled = isNamed && task.role === "reviewer" && stage.closed === null;
  const options = { scope, language: i18n.language, enabled };
  const frame = useReviewFrameRead(options, () => latest.current);
  const pages = useUnitPageReads(options, pagesOf(stage.range));
  return { task, scope, wanted, latest, isNamed, options, frame, pages, replaceUnit };
}

/** Where he is, with its place in the left column, and the way to another unit. */
function usePlace(
  { wanted, latest, replaceUnit, frame, pages }: ReturnType<typeof useReads>,
  stage: ReviewStage,
  change: ChangeReviewStage,
) {
  const { data: answer } = frame;
  const rows = pages.flatMap(({ data }) => data?.data.items ?? []);
  const found = answer === undefined ? null : placeNow(wanted, answer, stage.moved, rows);
  const position = rows.find(({ unitId }) => unitId === found?.unitId)?.position;
  const place = found === null ? null : { ...found, position: position ?? found.position };
  /** Where he will be: a move is there before the page is drawn again. */
  const at = useRef<UnitPlace | null>(place);
  if (at.current === null || latest.current === wanted) at.current = place;
  const go = (to: UnitPlace) => {
    const { datasetItemId, annotatorId } = addressOf(to);
    if (annotatorId === null) return;
    at.current = to;
    latest.current = { datasetItemId, annotatorId };
    stage.may.unit = true;
    change(() => ({ moved: to, failedUnit: null }));
    replaceUnit(datasetItemId, annotatorId);
  };
  /** To a unit that is in none of the loaded rows: only the frame says what it is called. */
  const leadTo = ({ datasetItemId, annotatorId }: NextUnit) => {
    at.current = null;
    latest.current = { datasetItemId, annotatorId };
    stage.may.unit = true;
    change(() => ({ moved: null, failedUnit: null }));
    replaceUnit(datasetItemId, annotatorId);
  };
  return { place, at, go, leadTo };
}

/** What names the snapshot of the unit he is at, and whether it is open. */
function useSnapshot(
  { tabId }: WorkspacePage,
  { taskId, runType }: WorkspaceScope,
  answer: ReviewFrameAnswer | undefined,
  unitId: string | null,
) {
  const key = reviewKey({ tabId, taskId, runType, unitId: unitId ?? "" });
  const { outputTypes, itemNames } = answer?.frame ?? NOTHING_SET;
  const settings = useMemo(
    () => answeringKey("", outputTypes, itemNames),
    [outputTypes, itemNames],
  );
  return { key, settings, isOpen: useIsOpen(key, settings) };
}

/**
 * Reads the workspace for the address and folds the reads into one screen.
 *
 * @param page The workspace tab and the way to show a notice.
 */
export function useReviewWorkspace(page: WorkspacePage = NO_PAGE): ReviewWorkspaceModel {
  const { task: named } = useWorkspaceAddress();
  const [stage, change] = useReviewStage(named === null ? NO_SCOPE : scopeOf(named));
  const base = useReads(stage);
  const { task, scope, wanted, isNamed, options, frame, pages } = base;
  const { place, at, go, leadTo } = usePlace(base, stage, change);
  const unitId = place?.unitId ?? null;
  const unit = useUnitRead(options, unitId);
  const reads: ReviewReads = { frame, unit, pages };
  const closed = isNamed ? closureOf(stage, frame, unit, pages) : null;
  const retries = useRetries(stage, change, reads);
  const reach = useReach(frame.data, pages, change);
  const { data: answer } = frame;
  const queue = foldUnits({
    ...{ answer, pages, retry: retries.queue, reach },
    hasFailed: stage.failedQueue,
  });
  const standing = unitStanding(queue.kind === "rows" ? queue.rows : NO_ROWS, unitId);
  const snapshot = useSnapshot(page, scope, answer, unitId);
  const outcomes = useReviewEvents({
    ...{ scope, language: options.language, ...page, stage, change, reads, closed },
    ...{ wanted, place, ...snapshot, standing, reach, go },
  });

  const { flush } = useDecisionDraft({ scope, tabId: page.tabId, key: snapshot.key, outcomes });
  const lead = (next: NextUnit) => {
    const row = queue.kind === "rows" ? queue.rows.find(isUnit(next)) : undefined;
    if (row === undefined) leadTo(next);
    else go(placeOfRow(row));
  };
  const { ports, ledTo } = useReviewPorts({ tabId: page.tabId, outcomes, lead });
  const sending = { scope, page, key: snapshot.key, isOpen: snapshot.isOpen, ports };
  const submit = useReviewSubmit({
    ...sending,
    outputTypes: (answer?.frame ?? NOTHING_SET).outputTypes,
  });
  const rule = useArbitrationSubmit(sending);

  const recheck = useRecheck(scope, options.language, frame.refetch);

  const shown =
    answer === undefined || place === null
      ? null
      : {
          ...{ answer, place, standing, queue, runType: scope.runType },
          ...movesOf(queue, at, go),
          guidelines: reviewerGuidelines(scope, answer.frame.guidelineId, {
            recheck,
            deny: outcomes.denied,
          }),
          unit: foldUnit({
            ...{ answer, place, unit, retry: retries.unit },
            ...{ reviewKey: snapshot.key, isOpen: snapshot.isOpen },
            hasFailed: unitId !== null && stage.failedUnit === unitId,
          }),
        };
  const isSettled = answer !== undefined && isSameUnit(answer.asked, wanted) && isFinal(frame);
  const screen = foldReviewScreen({
    isNamed,
    closed,
    frame,
    retry: retries.frame,
    isSettled,
    shown,
  });
  return { task, screen, outcomes, flush, submit, rule, ledTo };
}
