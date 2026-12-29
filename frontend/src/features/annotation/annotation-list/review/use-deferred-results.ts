/**
 * The answers that were too large for the page (reviewer-list-rows design D6;
 * ui-design §畫面狀態). Such a row says so (`answersDeferred`); its item is read
 * afterwards, one item at a time in the order of the rows, because the platform
 * reads only one for the whole process. An ordinary task asks for nothing.
 *
 * What was read belongs to one answer of the list: its key holds that answer's
 * number, so the two are read again together and an older one is never drawn
 * beside newer rows. While the list itself is being read, or another page is,
 * no item is: the request on its way is given up.
 */
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { isApiError } from "@/api/api-error";
import { getGetReviewItemQueryKey, getReviewItem } from "@/api/generated/label-suite";
import type { ReviewListItemData, ReviewListUnitData } from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";

import { OWN_ITEM_PENDING } from "../../annotation-workspace/review/review-screen";
import { guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";

/** The only role this read is for. */
const ROLE = "reviewer";

/**
 * How long one item may take: the 20 seconds the platform has for it (clarification
 * A-9), and 10 more for the way there and back. The usual 15 seconds of a request
 * would give up an answer that is still coming.
 */
const TIMEOUT_MS = 30_000;

/** The key while nothing is to be read. */
const NOTHING = ["annotation-list", "no-review-item"] as const;

/** The list whose rows leave something out. */
export interface DeferredList {
  /** The task. */
  taskId: string;
  /** The stage. */
  runType: AnnotationRunType;
  /** Which answer of the list the rows are from. */
  serial: number;
  /** The rows on screen. */
  units: readonly ReviewListUnitData[];
  /** The rows are the answer of these very conditions, and the list is not being read. */
  isSettled: boolean;
  /** The conditions, so that reading the list again is tried once for each. */
  conditions: string;
  /** Reads the list again. */
  reread: () => void;
}

/** The rows, and whether what they left out could be read. */
export interface DeferredResults {
  /** The rows with the answers that are there; the others still say that theirs are not. */
  units: ReviewListUnitData[];
  /** An item could not be read. */
  isFailed: boolean;
  /** What an item was refused with when the reviewer may read none at all; null otherwise. */
  denial: unknown;
}

/** The items whose rows leave something out, each once, in the order of the rows. */
function deferredItems(units: readonly ReviewListUnitData[]): string[] {
  const ids = units.filter(({ review }) => review?.answersDeferred === true);
  return [...new Set(ids.map(({ datasetItemId }) => datasetItemId))];
}

/** A row with its answers put in; as it is while they are not there. */
function filled(
  unit: ReviewListUnitData,
  items: ReadonlyMap<string, ReviewListItemData>,
): ReviewListUnitData {
  const item = items.get(unit.datasetItemId);
  const own = item?.units.find(({ unitId }) => unitId === unit.unitId);
  if (item === undefined || own === undefined || unit.review?.answersDeferred !== true) return unit;
  const { statistics } = item;
  const review = { ...unit.review, answersDeferred: false, results: own.results, statistics };
  return { ...unit, review };
}

/** True when an item that was read has no answer for one of its rows: the unit is not his any more. */
function hasLostUnit(
  units: readonly ReviewListUnitData[],
  items: ReadonlyMap<string, ReviewListItemData>,
): boolean {
  return units.some((unit) => {
    if (unit.review?.answersDeferred !== true) return false;
    const item = items.get(unit.datasetItemId);
    return item !== undefined && !item.units.some(({ unitId }) => unitId === unit.unitId);
  });
}

/** Which answer of the list a cached item belongs to. */
function serialOf(key: readonly unknown[]): unknown {
  const last = key.at(-1);
  return typeof last === "object" && last !== null && "list" in last ? last.list : undefined;
}

/** Forgets the items that belong to older answers of this task's lists. */
function dropOlder(client: QueryClient, taskId: string, serial: number): void {
  const [path] = getGetReviewItemQueryKey(taskId, ROLE, "");
  client.removeQueries({
    predicate: ({ queryKey }) =>
      typeof queryKey[0] === "string" &&
      queryKey[0].startsWith(path) &&
      Number(serialOf(queryKey)) < serial,
  });
}

/**
 * How an item's refusal is read: `changed` when somebody has just changed the
 * item (`409`, `404`), so that the list as it was is out of date.
 */
function refusalOf(error: unknown): "changed" | "denied" | "failed" | null {
  if (error === null) return null;
  if (isApiError(error) && error.code === OWN_ITEM_PENDING) return "changed";
  const failure = failureOf(error);
  if (failure === "pending") return null;
  return failure === "notFound" ? "changed" : failure;
}

/** Reads what the rows of a list leave out. */
export function useDeferredResults(list: DeferredList): DeferredResults {
  const { taskId, runType, serial, units, isSettled, conditions, reread } = list;
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationList");
  const params = { runType };
  const keyOf = (id: string) => [
    ...getGetReviewItemQueryKey(taskId, ROLE, id, params),
    { list: serial, language: i18n.language },
  ];

  const wanted = deferredItems(units);
  const items = new Map<string, ReviewListItemData>();
  for (const id of wanted) {
    const item = client.getQueryData<ReviewListItemData>(keyOf(id));
    if (item !== undefined) items.set(id, item);
  }
  // The answer of the one that is read draws the hook again, and the next one is then missing.
  const next = isSettled ? wanted.find((id) => !items.has(id)) : undefined;
  const { error } = useQuery<ReviewListItemData>({
    queryKey: next === undefined ? NOTHING : keyOf(next),
    queryFn: async ({ signal }) => {
      const answer = await guardedRead(client, signal, (guarded) =>
        getReviewItem(taskId, ROLE, next ?? "", params, { timeoutMs: TIMEOUT_MS }, guarded),
      );
      return answer.data;
    },
    enabled: next !== undefined,
    // The answer is read from the cache above, so the hook has to be drawn again when it is there.
    notifyOnChangeProps: ["data", "error"],
    // It is as new as the list's answer it belongs to, and is let go of with it.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });

  const refusal = refusalOf(error);
  const isChanged = refusal === "changed" || (isSettled && hasLostUnit(units, items));
  const [rereadFor, setRereadFor] = useState<string | null>(null);
  const isReread = rereadFor === conditions;
  // Once everything is there, a later change may read the list again.
  const isComplete = isSettled && !isChanged && next === undefined;

  useEffect(() => {
    if (isComplete) setRereadFor(null);
  }, [isComplete]);
  useEffect(() => {
    if (!isChanged || isReread) return;
    setRereadFor(conditions);
    reread();
  }, [isChanged, isReread, conditions, reread]);
  useEffect(() => {
    if (isSettled) dropOlder(client, taskId, serial);
  }, [client, taskId, serial, isSettled]);

  return {
    units: units.map((unit) => filled(unit, items)),
    // What has changed is a failure only when the list, read again, still says the same.
    isFailed: refusal === "failed" || (isChanged && isReread),
    denial: refusal === "denied" ? error : null,
  };
}
