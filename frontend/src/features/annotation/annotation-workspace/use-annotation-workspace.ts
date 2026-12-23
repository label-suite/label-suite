/**
 * The annotation workspace's reads and what the page draws from them
 * (annotation-workspace-open ui-design §資料來源, §換一筆, §開著的時候情況變了;
 * design D3; api-contract §畫面怎麼處理每一種回應):
 *
 * - The address decides which item is shown. A move changes the address, the
 *   place and the row at once; the question is a skeleton until its own answer
 *   is there, so an old question never stands under a new place.
 * - The frame's current item is compared once per answer, and only with the
 *   item that request was sent for (workspace-course).
 * - Once the task may not be read, nothing that was read is drawn or kept, in
 *   either language, until the page is entered again.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { TaskAddress } from "@/lib/annotation-address";

import { dropQueue, scopeOf, type WorkspaceScope } from "./annotation-workspace-cache";
import { useWorkspaceAddress } from "./use-workspace-address";
import { useWorkspaceEvents } from "./use-workspace-events";
import { failPart, useWorkspaceStage, type ChangeStage, type Stage } from "./use-workspace-stage";
import type { CoursePorts } from "./workspace-course";
import type { QueueEdge, WorkspaceScreen } from "./workspace-model";
import { useFrameRead, useItemRead, useQueueReads } from "./workspace-reads";
import {
  lastPageOf,
  mayBeHis,
  pagesOf,
  standingOf,
  type FrameAnswer,
  type Standing,
} from "./workspace-rules";
import {
  foldOpen,
  foldQuestion,
  foldQueue,
  foldScreen,
  movesOf,
  refusalOf,
  type FrameRead,
  type ItemRead,
  type PageRead,
} from "./workspace-screen";

/** Everything the page and its view draw from. */
export interface AnnotationWorkspaceModel {
  /** The task, the role, the stage and the list's view states of the address; null without a task. */
  task: TaskAddress | null;
  /** The item in the address; null without one. */
  sample: string | null;
  /** What the page draws. */
  screen: WorkspaceScreen;
}

/** Stands in for a scope when the address names nothing to read. */
const NO_SCOPE: WorkspaceScope = { taskId: "", role: "annotator", runType: "dry_run" };

/** The parts Retry is under way for. */
type RetryPart = "frame" | "item" | "queue";

/** What the course may ask for, wired to the reads, the address and the stage. */
function usePorts(
  scope: WorkspaceScope,
  stage: Stage,
  change: ChangeStage,
  askFrame: () => Promise<unknown>,
  readItem: () => Promise<unknown>,
  replace: (datasetItemId: string) => void,
): CoursePorts {
  const client = useQueryClient();
  const { taskId, role, runType } = scope;
  const { course, drops: dropped } = stage;
  return useMemo<CoursePorts>(
    () => ({
      askFrame: () => void askFrame(),
      readItem: () => void readItem(),
      moveTo: (datasetItemId) => {
        course.sample = datasetItemId;
        replace(datasetItemId);
      },
      showPage: (page, drops) => {
        if (drops !== dropped) dropQueue(client, { taskId, role, runType });
        change(({ range, drops: before }) => {
          const shown = range !== null && range.first <= page && page <= range.last;
          if (shown && drops === before) return {};
          return { range: { first: page, last: page }, drops, failedQueue: false };
        });
      },
      fail: (part) => {
        change(() => failPart(part, course.sample));
      },
    }),
    [askFrame, readItem, client, taskId, role, runType, course, dropped, replace, change],
  );
}

/** Reads the page at an end of the left column, on demand and before the reader gets there. */
function useReach(
  answer: FrameAnswer | undefined,
  pages: readonly PageRead[],
  change: ChangeStage,
): (edge: QueueEdge) => void {
  const last = lastPageOf(answer?.frame.itemCount ?? 0);
  const readingFirst = pages.at(0)?.data === undefined;
  const readingLast = pages.at(-1)?.data === undefined;
  return useCallback(
    (edge) => {
      change(({ range }) => {
        if (range === null) return {};
        if (edge === "before" && range.first > 0 && !readingFirst) {
          return { range: { ...range, first: range.first - 1 } };
        }
        if (edge === "after" && range.last < last && !readingLast) {
          return { range: { ...range, last: range.last + 1 } };
        }
        return {};
      });
    },
    [change, last, readingFirst, readingLast],
  );
}

/** Retry of each part: it lifts what was used up and reads the part again. */
function useRetries(
  stage: Stage,
  change: ChangeStage,
  reads: { frame: FrameRead; item: ItemRead; pages: readonly PageRead[] },
) {
  const [retrying, setRetrying] = useState<RetryPart | null>(null);
  const run = (part: RetryPart, read: () => Promise<unknown>) => () => {
    stage.course.onRetry();
    setRetrying(part);
    void read().finally(() => {
      setRetrying((now) => (now === part ? null : now));
    });
  };
  const broken = reads.pages.filter((page) => page.isError);
  const part = (name: RetryPart, read: () => Promise<unknown>) => ({
    retry: run(name, read),
    retrying: retrying === name,
  });
  return {
    frame: part("frame", () => reads.frame.refetch()),
    item: part("item", () => {
      change(() => ({ failedItem: null }));
      return reads.item.refetch();
    }),
    queue: part("queue", () => {
      change(() => ({ failedQueue: false }));
      if (broken.length > 0) return Promise.all(broken.map((page) => page.refetch()));
      stage.course.dropOnNextFrame();
      return reads.frame.refetch();
    }),
  };
}

/** Reads the page at an end before the reader gets there. */
function useNearEnds(standing: Standing | null, reach: (edge: QueueEdge) => void): void {
  const before = standing?.near.before ?? false;
  const after = standing?.near.after ?? false;
  useEffect(() => {
    if (before) reach("before");
    if (after) reach("after");
  }, [before, after, reach]);
}

/** Reads the workspace for the address and folds the reads into one screen. */
export function useAnnotationWorkspace(): AnnotationWorkspaceModel {
  const { i18n } = useTranslation("annotationWorkspace");
  const { task, sample, replace } = useWorkspaceAddress();
  const scope = useMemo(() => (task === null ? NO_SCOPE : scopeOf(task)), [task]);
  const current = sample ?? "";
  const [stage, change] = useWorkspaceStage(scope, i18n.language, current);
  const { course } = stage;
  useEffect(() => {
    course.sample = current;
  }, [course, current]);

  const named = task !== null && sample !== null;
  const readable = named && task.role === "annotator";
  const options = { scope, language: i18n.language, enabled: readable && stage.refusal === null };
  const frame: FrameRead = useFrameRead(options, () => course.sample);
  const enabled = options.enabled && mayBeHis(frame.data, current);
  const item: ItemRead = useItemRead({ ...options, enabled }, current);
  const pages: PageRead[] = useQueueReads(options, pagesOf(stage.range));

  const refusal = readable ? refusalOf(stage, frame, [item, ...pages]) : null;
  const ports = usePorts(scope, stage, change, frame.refetch, item.refetch, replace);
  const reach = useReach(frame.data, pages, change);
  const retries = useRetries(stage, change, { frame, item, pages });
  const queue = foldQueue({
    stage,
    answer: frame.data,
    pages,
    frameFailed: frame.isError && !frame.isFetching,
    retry: retries.queue,
    reach,
  });
  const standing = queue.kind === "rows" ? standingOf(queue.rows, current) : null;
  useWorkspaceEvents(
    { scope, sample: current, stage, ports, frame, item, pages, standing, refusal },
    change,
    replace,
  );
  useNearEnds(standing, reach);

  const open = (answer: FrameAnswer) =>
    foldOpen({
      answer,
      runType: scope.runType,
      sample: current,
      question: foldQuestion({ stage, answer, sample: current, item, retry: retries.item }),
      queue,
      standing,
      moves: movesOf(course, queue, replace),
    });
  const closed = named ? (readable ? refusal : "notFound") : "leave";
  return { task, sample, screen: foldScreen({ closed, frame, retry: retries.frame, open }) };
}
