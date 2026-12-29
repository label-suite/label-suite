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
import { failureOf } from "../read-failure";
import type { ListArea } from "./annotation-list-area";
import { KEEP_UNTIL_TAB_CLOSES, type ListRead, type Read } from "./list-read";
import { useReviewList } from "./review/use-review-list";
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
  const taskId = task?.taskId ?? "";
  const role = task?.role ?? "annotator";
  const runType = task?.runType ?? "dry_run";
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
  const items = useItemList(task ?? NO_TASK, pages, enabled && role === "annotator");
  const units = useReviewList(task ?? NO_TASK, pages, enabled && role === "reviewer");
  const list = role === "reviewer" ? units : items;

  const { correctOverflow } = params;
  useEffect(() => {
    if (list.isPastEnd) correctOverflow();
  }, [list.isPastEnd, correctOverflow]);

  return foldAnnotationList({ params, task, taskQuery, list });
}

/** What {@link foldAnnotationList} folds. */
interface Folded {
  params: AnnotationListParams;
  task: TaskAddress | null;
  taskQuery: Read<{ data: AnnotationTaskData }>;
  /** The list of the acting role. */
  list: ListRead;
}

/** Decides the screen from the address and the two reads. */
function foldAnnotationList({ params, task, taskQuery, list }: Folded): AnnotationListModel {
  const { address } = params;
  const base = { params, blocked: false, actingRole: null, settled: true } as const;
  if (task === null) {
    return { ...base, screen: { kind: address.entry ? "picker" : "notSelected" } };
  }
  const failures = [
    taskQuery.isError ? failureOf(taskQuery.error) : null,
    list.isError ? failureOf(list.error) : null,
  ];
  const refusal = failures.find((failure) => failure === "notFound" || failure === "denied");
  if (refusal === "notFound") {
    return { ...base, screen: { kind: "notFound", taskId: task.taskId }, blocked: true };
  }
  if (refusal === "denied") return { ...base, screen: { kind: "denied" }, blocked: true };

  const reading = taskQuery.isFetching || list.isFetching;
  const retryAll = () => {
    void taskQuery.refetch();
    list.refetch();
  };
  if (failures[0] === "failed") {
    return {
      ...base,
      screen: { kind: "failed", retry: retryAll, retrying: reading },
    };
  }
  if (taskQuery.data === undefined) {
    return { ...base, screen: { kind: "loading", address: task }, settled: false };
  }
  const area = list.area(taskQuery.data.data);
  return {
    ...base,
    screen: {
      kind: "task",
      task: taskQuery.data.data,
      address: task,
      area,
      noActionable: task.role === "reviewer" && task.notice === "no_actionable_review",
      isOwnFirst: task.role === "reviewer" && task.notice === "own_annotation_first",
    },
    settled: area.kind !== "skeleton" && !reading,
    actingRole: task.role,
  };
}
