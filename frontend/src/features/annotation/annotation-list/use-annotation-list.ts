/**
 * The annotation list's reads and what the page draws from them
 * (annotation-list-shell ui-design §資料來源, §畫面狀態; design D4):
 *
 * - The task's card and the acting role's list are read together once the address is tidy;
 *   they live until the tab closes and are read again each time the page
 *   mounts, so a switch back draws the last answer first. Their keys carry the
 *   task, the role and the stage, so a task never shows another's data, and
 *   the language, which the summaries and the search follow.
 * - A refusal is read as a refusal: `404` is 「找不到這個任務」, a closed cell
 *   (`403 PERMISSION_DENIED`) is the denied screen, anything else is a
 *   failure with Retry. A read that fails again replaces the old numbers; they
 *   are never shown as the latest. A `401` is the HTTP boundary's business.
 * - A reviewer's card waits for the summary of the task's reviews too, and what
 *   is read of another round than the summary is not drawn under it
 *   (reviewer-list-summary ui-design §兩個回應不是同一次執行).
 * - Every read follows the session it started under (guarded-read).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  getAnnotationTask,
  getGetAnnotationTaskQueryKey,
  useGetAnnotationTask,
} from "@/api/generated/label-suite";
import type { AnnotationTaskData } from "@/api/generated/label-suite.schemas";
import { toTaskAddress, type AnnotationRole, type TaskAddress } from "@/lib/annotation-address";

import { guardedRead } from "../guarded-read";
import { failureOf, type ReadFailure } from "../read-failure";
import type { ListArea } from "./annotation-list-area";
import { KEEP_UNTIL_TAB_CLOSES, type ListRead, type Read } from "./list-read";
import { useReviewList } from "./review/use-review-list";
import {
  useReviewProgress,
  type ReviewProgress,
  type ReviewRead,
} from "./review/use-review-progress";
import type { AnnotationListParams } from "./use-annotation-list-params";
import { useAnnotationListParams } from "./use-annotation-list-params";
import { useItemList } from "./use-item-list";

/** Stands in while the address names no task: nothing is read then. */
const NO_TASK: TaskAddress = {
  taskId: "",
  notice: null,
  role: "annotator",
  runType: "dry_run",
  annotatorId: null,
  reviewerId: null,
  view: { status: null, q: "", page: 1, limit: 20 },
};

/** What the page draws under the header. */
export type AnnotationListScreen =
  | { kind: "picker" }
  | { kind: "notSelected" }
  | {
      /** The first read: the card and the list draw their skeletons. */
      kind: "loading";
      /** What the address says. */
      address: TaskAddress;
    }
  | {
      /** The card or the list could not be read as a whole. */
      kind: "failed";
      /** Reads both again. */
      retry: () => void;
      /** A retry is under way. */
      retrying: boolean;
    }
  | { kind: "notFound"; taskId: string }
  | { kind: "denied" }
  | {
      kind: "task";
      /** The task as the acting role sees it. */
      task: AnnotationTaskData;
      /** What the address says. */
      address: TaskAddress;
      /** The reviews of the whole task; null for an annotator. */
      review: ReviewProgress | null;
      /** What the list shows. */
      area: ListArea;
      /** 「快速審核」 found nothing to review, and the address says so. */
      noActionable: boolean;
      /** He was sent back from a unit of an item he has to annotate first, and the address says so. */
      isOwnFirst: boolean;
    };

/** Everything the page and its view draw from. */
export interface AnnotationListModel {
  /** The address and its page controls. */
  params: AnnotationListParams;
  /** What the page draws. */
  screen: AnnotationListScreen;
  /** The reads have a final answer: the tab's first result (and the end of a blocked mark). */
  settled: boolean;
  /** The task cannot be seen: not found, or the role's cell is closed. */
  blocked: boolean;
  /** The acting role to tell the sidebar, once the task is readable. */
  actingRole: AnnotationRole | null;
}

/** Reads the annotation list for the address and folds the reads into one screen. */
export function useAnnotationList(): AnnotationListModel {
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationList");
  const params = useAnnotationListParams();
  const { address } = params;
  const task = useMemo(() => toTaskAddress(address), [address]);
  const target = task ?? NO_TASK;
  const { taskId, role, runType } = target;
  const enabled = params.ready && task !== null;

  const taskParams = { runType };
  const taskQuery = useGetAnnotationTask(taskId, role, taskParams, {
    query: {
      queryKey: [
        ...getGetAnnotationTaskQueryKey(taskId, role, taskParams),
        { language: i18n.language },
      ],
      queryFn: ({ signal }) =>
        guardedRead(client, signal, (guarded) =>
          getAnnotationTask(taskId, role, taskParams, undefined, guarded),
        ),
      enabled,
      ...KEEP_UNTIL_TAB_CLOSES,
    },
  });

  const pages = params.page.params;
  const isReviewer = role === "reviewer";
  const items = useItemList(target, pages, enabled && !isReviewer);
  const units = useReviewList(target, pages, enabled && isReviewer);
  const review = useReviewProgress(target, units, enabled && isReviewer);
  const list = isReviewer ? units : items;

  const { correctOverflow } = params;
  useEffect(() => {
    if (list.isPastEnd) correctOverflow();
  }, [list.isPastEnd, correctOverflow]);

  return foldAnnotationList({ params, task, taskQuery, list, review: isReviewer ? review : null });
}

/** What {@link foldAnnotationList} folds. */
interface Folded {
  params: AnnotationListParams;
  task: TaskAddress | null;
  taskQuery: Read<{ data: AnnotationTaskData }>;
  /** The list of the acting role. */
  list: ListRead;
  /** The reviews of the whole task; null for an annotator. */
  review: ReviewRead | null;
}

/** What a read was refused or failed with; null when it was not. */
function refusalOf(read: Pick<Read<unknown>, "error" | "isError">): ReadFailure | null {
  return read.isError ? failureOf(read.error) : null;
}

/** What the list shows; rows of another round than the card's are not drawn. */
function areaUnder(review: ReviewRead | null, list: ListRead, task: AnnotationTaskData): ListArea {
  return review?.isOtherList === true ? { kind: "skeleton" } : list.area(task);
}

/** What every screen of the page has in common. */
const FINAL = { blocked: false, actingRole: null, settled: true } as const;

/** Decides the screen from the address and the reads. */
function foldAnnotationList(folded: Folded): AnnotationListModel {
  const { params, task, taskQuery, list, review } = folded;
  if (task === null) {
    const kind = params.address.entry ? "picker" : "notSelected";
    return { ...FINAL, params, screen: { kind } };
  }
  const card = [taskQuery, ...(review === null ? [] : [review.card])].map(refusalOf);
  const rest = [list, ...(review === null ? [] : [review.entries])].map(refusalOf);
  const refusal = [...card, ...rest].find(
    (failure) => failure === "notFound" || failure === "denied",
  );
  if (refusal === "notFound") {
    return { ...FINAL, params, screen: { kind: "notFound", taskId: task.taskId }, blocked: true };
  }
  if (refusal === "denied") return { ...FINAL, params, screen: { kind: "denied" }, blocked: true };

  if (card.includes("failed") || review?.isOutOfStep === true) {
    const retry = () => {
      void taskQuery.refetch();
      review?.refetch();
      list.refetch();
    };
    const retrying = taskQuery.isFetching || list.isFetching || review?.isReading === true;
    return { ...FINAL, params, screen: { kind: "failed", retry, retrying } };
  }
  return foldOpenTask(folded, task);
}

/** The task with its list, or the skeletons until the card's reads are all there. */
function foldOpenTask(
  { params, taskQuery, list, review }: Folded,
  address: TaskAddress,
): AnnotationListModel {
  const progress = review === null ? null : review.progress;
  if (taskQuery.data === undefined || progress === undefined) {
    return { ...FINAL, params, screen: { kind: "loading", address }, settled: false };
  }
  const task = taskQuery.data.data;
  const area = areaUnder(review, list, task);
  const reading = taskQuery.isFetching || list.isFetching || review?.card.isFetching === true;
  const notice = address.role === "reviewer" ? address.notice : null;
  return {
    ...FINAL,
    params,
    screen: {
      kind: "task",
      task,
      address,
      review: progress,
      area,
      noActionable: notice === "no_actionable_review",
      isOwnFirst: notice === "own_annotation_first",
    },
    settled: area.kind !== "skeleton" && !reading,
    actingRole: address.role,
  };
}
