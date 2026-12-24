/**
 * Tells the workspace's course what was read, and does what it says
 * (annotation-workspace-open design D3). Each effect stands for one thing that
 * can happen: a frame arrives, a read is refused, the left column is complete,
 * the item is confirmed.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { dropWorkspace, keepItems, type WorkspaceScope } from "./annotation-workspace-cache";
import type { ChangeStage, Refusal, Stage } from "./use-workspace-stage";
import type { CoursePorts } from "./workspace-course";
import { readAhead } from "./workspace-reads";
import { agrees, type Standing } from "./workspace-rules";
import {
  isFinal,
  loadedPages,
  wasRefused,
  type FrameRead,
  type ItemRead,
  type PageRead,
} from "./workspace-screen";

/** What happened, and what to do it with. */
export interface WorkspaceEvents {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The item in the address. */
  sample: string;
  /** What is remembered. */
  stage: Stage;
  /** What the course can ask for; the same object while nothing changes. */
  ports: CoursePorts;
  /** The three reads. */
  frame: FrameRead;
  item: ItemRead;
  pages: readonly PageRead[];
  /** Where the item stands among the rows on the screen; null while there are none. */
  standing: Standing | null;
  /** Why the task may not be shown any more. */
  refusal: Refusal | null;
}

/** The task may not be read any more: everything of it goes, and the address is the last confirmed item. */
function useLoss(
  { scope, sample, stage, refusal }: WorkspaceEvents,
  change: ChangeStage,
  replace: (datasetItemId: string) => void,
): void {
  const client = useQueryClient();
  const { taskId, role, runType } = scope;
  const { course } = stage;
  const lost = refusal !== null && stage.refusal === null;
  useEffect(() => {
    if (!lost) return;
    change(() => ({ refusal }));
    dropWorkspace(client, { taskId, role, runType });
    const { confirmed } = course;
    if (refusal === "notFound" && confirmed !== null && confirmed !== sample) replace(confirmed);
  }, [lost, refusal, change, client, taskId, role, runType, course, sample, replace]);
}

/**
 * The frame: each new answer once, and the end of what waited for one that
 * failed. One that failed behind a question that stayed is asked for again when
 * he moves on (annotation-answering design D12).
 */
function useFrameEvents({ sample, stage, ports, frame, refusal }: WorkspaceEvents): void {
  const { course } = stage;
  const { data, isPlaceholderData, isError, isFetching } = frame;
  const open = refusal === null;
  useEffect(() => {
    if (open && data !== undefined && !isPlaceholderData && !isError) course.onFrame(data, ports);
  }, [open, course, data, isPlaceholderData, isError, ports]);
  useEffect(() => {
    if (isError && !isFetching) course.onFrameFailed();
  }, [course, isError, isFetching]);
  const failed = useRef(false);
  const at = useRef(sample);
  useEffect(() => {
    failed.current = isError && !isFetching;
  }, [isError, isFetching]);
  useEffect(() => {
    if (at.current === sample) return;
    at.current = sample;
    if (open && failed.current) ports.askFrame();
  }, [sample, open, ports]);
}

/** A `404` of the item or of a page: each one is told once. */
function useRefusedReads({ stage, ports, item, pages, refusal }: WorkspaceEvents): void {
  const { course } = stage;
  const open = refusal === null;
  const itemError = open && wasRefused(item) ? item.error : null;
  const refusedPage = pages.find((page) => wasRefused(page));
  const pageError = open ? (refusedPage?.error ?? null) : null;
  useEffect(() => {
    if (itemError !== null) course.onRefused("item", ports);
  }, [course, itemError, ports]);
  useEffect(() => {
    if (pageError !== null) course.onRefused("queue", ports);
  }, [course, pageError, ports]);
}

/** The left column: compared with the frame when both are final, and asked about an item it does not have. */
function useQueueEvents(events: WorkspaceEvents): void {
  const { stage, ports, frame, pages, sample, standing, refusal } = events;
  const { course, drops } = stage;
  const final =
    refusal === null && pages.length > 0 && isFinal(frame) && pages.every((page) => isFinal(page));
  const agreed = final && frame.data !== undefined && agrees(frame.data.frame, loadedPages(pages));
  const version = final
    ? [frame.data?.serial, ...pages.map((page) => page.dataUpdatedAt)].join()
    : null;
  useEffect(() => {
    if (version !== null) course.onCompared(agreed, drops, ports);
  }, [version, agreed, drops, course, ports]);

  const unplaced = agreed && standing !== null && standing.row === undefined;
  useEffect(() => {
    if (unplaced) course.onUnplaced(ports);
  }, [unplaced, sample, course, ports]);
}

/** The item was read well: it is the confirmed one, and the next in his direction is read ahead. */
function useConfirmed({ scope, sample, stage, item, standing, refusal }: WorkspaceEvents): void {
  const client = useQueryClient();
  const { taskId, role, runType } = scope;
  const { course } = stage;
  const confirmed = refusal === null && isFinal(item);
  const previous = standing?.previous ?? null;
  const next = standing?.next ?? null;
  useEffect(() => {
    if (!confirmed) return;
    course.onConfirmed();
    const of = { taskId, role, runType };
    const ahead = course.direction === 1 ? next : previous;
    const kept = [sample, course.left, ahead].filter((id) => id !== null);
    keepItems(client, of, kept);
    if (ahead !== null) readAhead(client, of, ahead);
  }, [confirmed, course, sample, previous, next, client, taskId, role, runType]);
}

/** Runs every event of the workspace. */
export function useWorkspaceEvents(
  events: WorkspaceEvents,
  change: ChangeStage,
  replace: (datasetItemId: string) => void,
): void {
  useLoss(events, change, replace);
  useFrameEvents(events);
  useRefusedReads(events);
  useQueueEvents(events);
  useConfirmed(events);
}
