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

import {
  dropQueue,
  dropWorkspace,
  scopeOf,
  type WorkspaceScope,
} from "./annotation-workspace-cache";
import type { WritePorts } from "./submission/apply-result";
import { discardTabAnswers, hasUnsavedAnswers } from "./submission/unsaved-answers";
import {
  forgetTaken,
  useAnswerWrites,
  type AnswerWrites,
  type WorkspacePage,
} from "./submission/use-answer-writes";
import { lastFrame, useRecheck } from "./use-recheck";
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
  wasRead,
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
  /** Saves and submits. */
  writes: AnswerWrites;
  /** The item the last submission led to; null for none. */
  ledTo: string | null;
}

/** Stands in for a scope when the address names nothing to read. */
const NO_SCOPE: WorkspaceScope = { taskId: "", role: "annotator", runType: "dry_run" };

/** The parts Retry is under way for. */
type RetryPart = "frame" | "item" | "queue";

/** What a submission led to: another item, or the end of his share. */
interface Led {
  /** The stage it happened in. */
  stage: string;
  to: string | null;
}

/** All of his items are submitted: the page goes back to the list. */
const DONE: WorkspaceScreen = { kind: "leave", isDone: true };

function isDone(led: Led | null): boolean {
  return led !== null && led.to === null;
}

/** What the result of a write may do with the workspace. */
function useWritePorts(
  tabId: string,
  scope: WorkspaceScope,
  language: string,
  stage: Stage,
  change: ChangeStage,
  askFrame: () => Promise<unknown>,
  replace: (datasetItemId: string) => void,
): { ports: WritePorts; led: Led | null } {
  const client = useQueryClient();
  const [led, setLed] = useState<Led | null>(null);
  const { course, id } = stage;
  const ports = useMemo<WritePorts>(
    () => ({
      sampleNow: () => course.sample,
      goOn: (datasetItemId) => {
        course.onMoved(datasetItemId, 1);
        setLed({ stage: id, to: datasetItemId });
        replace(datasetItemId);
      },
      finish: () => {
        // The tab goes with the page, and what he changed in another item would go with it.
        if (hasUnsavedAnswers(tabId)) void askFrame();
        else setLed({ stage: id, to: null });
      },
      refresh: () => void askFrame(),
      askShare: async () => {
        course.dropOnNextFrame();
        await askFrame();
        const { failure, answer, isSeen } = lastFrame(client, scope, language);
        if (!isSeen) return { isSeen, opened: null };
        const opened = failure === null ? answer?.frame.currentItem : null;
        return { isSeen: true, opened: opened?.datasetItemId ?? null };
      },
      deny: () => {
        change(() => ({ refusal: "denied" }));
        dropWorkspace(client, scope);
      },
    }),
    [tabId, client, scope, language, course, id, change, askFrame, replace],
  );
  return { ports, led: led?.stage === id ? led : null };
}

/** What the course may ask for, wired to the reads, the address and the stage. */
function usePorts(
  scope: WorkspaceScope,
  stage: Stage,
  change: ChangeStage,
  askFrame: () => Promise<unknown>,
  readItem: () => Promise<unknown>,
  replace: (datasetItemId: string) => void,
  onTaken: (datasetItemId: string) => void,
): CoursePorts {
  const client = useQueryClient();
  const { taskId, role, runType } = scope;
  const { course, drops: dropped } = stage;
  return useMemo<CoursePorts>(
    () => ({
      askFrame: () => void askFrame(),
      readItem: () => void readItem(),
      moveTo: (datasetItemId) => {
        onTaken(course.sample);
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
    [askFrame, readItem, client, taskId, role, runType, course, dropped, replace, onTaken, change],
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

/** The task may not be shown any more, or nothing of it is his: what he had not saved goes. */
function useClosed(screen: WorkspaceScreen, tabId: string, tellLost: () => void): void {
  const { kind } = screen;
  const isDone = kind === "leave" && screen.isDone === true;
  const closed = !isDone && (kind === "leave" || kind === "notFound" || kind === "denied");
  useEffect(() => {
    if (!closed || !hasUnsavedAnswers(tabId)) return;
    discardTabAnswers(tabId);
    // The other two say themselves that nothing can be done here.
    if (kind === "leave") tellLost();
  }, [closed, kind, tabId, tellLost]);
}

/** Whether the item of the address was read since he came to it; another item starts anew. */
function useIsRead(item: ItemRead, sample: string): boolean {
  const [last, setLast] = useState<string | null>(null);
  const isRead = wasRead(item, last === sample);
  const now = isRead ? sample : null;
  if (now !== last) setLast(now);
  return isRead;
}

/** Stands in for a page that keeps no answers and shows no notices. */
const NO_PAGE: WorkspacePage = { tabId: "", notify: () => undefined };

/**
 * Reads the workspace for the address and folds the reads into one screen.
 *
 * @param page The workspace tab and the way to show a notice.
 */
export function useAnnotationWorkspace(page: WorkspacePage = NO_PAGE): AnnotationWorkspaceModel {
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
  const isRead = useIsRead(item, current);
  const pages: PageRead[] = useQueueReads(options, pagesOf(stage.range));

  const refusal = readable ? refusalOf(stage, frame, [item, ...pages]) : null;
  const { ports: writePorts, led } = useWritePorts(
    page.tabId,
    scope,
    i18n.language,
    stage,
    change,
    frame.refetch,
    replace,
  );
  const writes = useAnswerWrites(scope, page, writePorts);
  const recheck = useRecheck(scope, i18n.language, frame.refetch);
  const { keyOf, tellLost } = writes;
  const onTaken = useCallback(
    (datasetItemId: string) => {
      forgetTaken(keyOf(datasetItemId), { tellLost });
    },
    [keyOf, tellLost],
  );
  const ports = usePorts(scope, stage, change, frame.refetch, item.refetch, replace, onTaken);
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
      question: foldQuestion({ stage, answer, sample: current, item, isRead, retry: retries.item }),
      queue,
      standing,
      moves: movesOf(course, queue, replace),
      files: { scope, recheck, deny: writePorts.deny },
    });
  const closed = named ? (readable ? refusal : "notFound") : "leave";
  const screen = isDone(led) ? DONE : foldScreen({ closed, frame, retry: retries.frame, open });
  useClosed(screen, page.tabId, tellLost);
  return { task, sample, screen, writes, ledTo: led?.to ?? null };
}
