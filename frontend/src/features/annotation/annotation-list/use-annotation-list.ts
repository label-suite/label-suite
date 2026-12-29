/**
 * The annotation list's reads and what the page draws from them
 * (annotation-list-shell ui-design §資料來源, §畫面狀態; design D4):
 *
 * - The task's card and the list are read together once the address is tidy;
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
  getListAnnotationItemsQueryKey,
  listAnnotationItems,
  useGetAnnotationTask,
  useListAnnotationItems,
} from "@/api/generated/label-suite";
import type {
  AnnotationItemDataPage,
  AnnotationTaskData,
  ListAnnotationItemsParams,
} from "@/api/generated/label-suite.schemas";
import { toTaskAddress, type AnnotationRole, type TaskAddress } from "@/lib/annotation-address";
import { deviceTimeZone } from "@/lib/date";
import { useKeepsOldRows } from "@/lib/use-keeps-old-rows";
import { toApiRange } from "@/lib/use-page-params";

import { guardedRead } from "../guarded-read";
import { failureOf } from "../read-failure";
import type { ListArea } from "./annotation-list-area";
import type { AnnotationListParams } from "./use-annotation-list-params";
import { useAnnotationListParams } from "./use-annotation-list-params";

/** The reads stay cached until the tab closes (ui-design §資料來源). */
const KEEP_UNTIL_TAB_CLOSES = Number.POSITIVE_INFINITY;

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

/** The part of a query this module reads. */
interface Read<Data> {
  data: Data | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  refetch: () => Promise<unknown>;
}

/** The list's area: the rows, or why there are none. */
function areaOf(
  items: Read<{ data: AnnotationItemDataPage }>,
  keepsOldRows: boolean,
  task: AnnotationTaskData,
  address: TaskAddress,
  retry: () => void,
): ListArea {
  const page = items.data?.data;
  if (items.isError) {
    if (failureOf(items.error) === "pending") return { kind: "skeleton" };
    return { kind: "error", retry, retrying: items.isFetching };
  }
  // An empty answer of earlier conditions says nothing about these ones.
  if (page === undefined || !keepsOldRows) return { kind: "skeleton" };
  const overflow = page.items.length === 0 && page.total > 0;
  if (overflow) return { kind: "skeleton" };
  if (page.total === 0) {
    // A filter only explains an empty list when the annotator has items at all.
    const filtered = address.role === "annotator" && (task.itemCount ?? 0) > 0;
    return { kind: "empty", filtered };
  }
  return {
    kind: "rows",
    items: page.items,
    total: page.total,
    totalPages: Math.max(1, page.totalPages),
    page: address.view.page,
    busy: items.isPlaceholderData || items.isFetching,
  };
}

/** The stage a list read was asked for; it is in the parameters, not in the url part of the key. */
function runTypeOf(key: readonly unknown[]): unknown {
  const params = key[1];
  return typeof params === "object" && params !== null && "runType" in params
    ? params.runType
    : undefined;
}

/** Two list reads are of the same list when the task and role (the url) and the stage are the same. */
function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a[0] === b[0] && runTypeOf(a) === runTypeOf(b);
}

/** {@link useKeepsOldRows} for the list's read. */
function useKeepsOldItems(items: Read<{ data: AnnotationItemDataPage }>): boolean {
  const { isPlaceholderData, isError, data } = items;
  return useKeepsOldRows({ isPlaceholderData, isError, rowCount: data?.data.items.length ?? 0 });
}

/**
 * What the list asks the platform for. The search and the zone its times are
 * compared in go together; a reviewer's search stays in the address (#776).
 */
function itemParamsOf(params: AnnotationListParams): ListAnnotationItemsParams {
  const { role, runType, view } = params.address;
  const search = role === "annotator" ? view.q : "";
  return {
    runType,
    ...(params.status === null ? {} : { status: params.status }),
    ...(search === "" ? {} : { search, timeZone: deviceTimeZone() }),
    ...toApiRange(params.page.params),
  };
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
      staleTime: 0,
      refetchOnMount: "always",
      gcTime: KEEP_UNTIL_TAB_CLOSES,
    },
  });

  const itemParams = itemParamsOf(params);
  // The answer is in the interface language, so the key holds it, last (annotation-list-cache reads the first two).
  const itemsKey = [
    ...getListAnnotationItemsQueryKey(taskId, role, itemParams),
    { language: i18n.language },
  ];
  const itemsQuery = useListAnnotationItems(taskId, role, itemParams, {
    query: {
      queryKey: itemsKey,
      queryFn: ({ signal }) =>
        guardedRead(client, signal, (guarded) =>
          listAnnotationItems(taskId, role, itemParams, undefined, guarded),
        ),
      enabled,
      staleTime: 0,
      refetchOnMount: "always",
      gcTime: KEEP_UNTIL_TAB_CLOSES,
      // Another page of the same task, role and stage keeps its rows on screen; no other read does.
      placeholderData: (previous, previousQuery) =>
        previousQuery !== undefined && sameList(previousQuery.queryKey, itemsKey)
          ? previous
          : undefined,
    },
  });

  const answered = itemsQuery.data?.data;
  const overflow =
    answered !== undefined &&
    !itemsQuery.isPlaceholderData &&
    !itemsQuery.isFetching &&
    answered.items.length === 0 &&
    answered.total > 0;
  const { correctOverflow } = params;
  useEffect(() => {
    if (overflow) correctOverflow();
  }, [overflow, correctOverflow]);

  const keepsOldRows = useKeepsOldItems(itemsQuery);
  return foldAnnotationList({ params, task, taskQuery, itemsQuery, keepsOldRows });
}

/** What {@link foldAnnotationList} folds. */
interface Folded {
  params: AnnotationListParams;
  task: TaskAddress | null;
  taskQuery: Read<{ data: AnnotationTaskData }>;
  itemsQuery: Read<{ data: AnnotationItemDataPage }>;
  /** The rows of earlier conditions may stay while the new ones are read. */
  keepsOldRows: boolean;
}

/** Decides the screen from the address and the two reads. */
function foldAnnotationList({
  params,
  task,
  taskQuery,
  itemsQuery,
  keepsOldRows,
}: Folded): AnnotationListModel {
  const { address } = params;
  const base = { params, blocked: false, actingRole: null, settled: true } as const;
  if (task === null) {
    return { ...base, screen: { kind: address.entry ? "picker" : "notSelected" } };
  }
  const failures = [
    taskQuery.isError ? failureOf(taskQuery.error) : null,
    itemsQuery.isError ? failureOf(itemsQuery.error) : null,
  ];
  const refusal = failures.find((failure) => failure === "notFound" || failure === "denied");
  if (refusal === "notFound") {
    return { ...base, screen: { kind: "notFound", taskId: task.taskId }, blocked: true };
  }
  if (refusal === "denied") return { ...base, screen: { kind: "denied" }, blocked: true };

  const reading = taskQuery.isFetching || itemsQuery.isFetching;
  const retryAll = () => {
    void taskQuery.refetch();
    void itemsQuery.refetch();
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
  const area = areaOf(itemsQuery, keepsOldRows, taskQuery.data.data, task, () => {
    void itemsQuery.refetch();
  });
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
