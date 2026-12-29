/**
 * What the left column of the reviewer's workspace does by itself when its
 * pages were read (annotation-review-unit ui-design §左欄).
 */
import { useEffect, useRef } from "react";

import type { QueueEdge } from "../workspace-model";
import { isFinal, wasRefused } from "../workspace-screen";
import type { ReviewReads } from "./review-reads";
import { agreesWithFrame, type UnitStanding } from "./review-rules";
import { loadedUnitPages } from "./review-screen";
import type { ChangeReviewStage, ReviewClosure, ReviewStage } from "./use-review-stage";

/** What {@link useQueueEvents} looks at. */
export interface QueueEvents {
  reads: ReviewReads;
  /** What is remembered. */
  stage: ReviewStage;
  change: ChangeReviewStage;
  /** Why nothing may be shown any more. */
  closed: ReviewClosure | null;
  /** Where the unit stands in the left column. */
  standing: UnitStanding;
  /** Reads the page at an end of the left column. */
  reach: (edge: QueueEdge) => void;
}

/** The left column: compared with the frame when both are final, and read again, once, when they do not agree. */
export function useQueueEvents(events: QueueEvents): void {
  const { reads, stage, change, closed, standing, reach } = events;
  const { frame, pages } = reads;
  const isSettled =
    closed === null &&
    isFinal(frame) &&
    pages.length > 0 &&
    pages.every((page) => isFinal(page) || wasRefused(page));
  const isAgreed =
    isSettled &&
    frame.data !== undefined &&
    !pages.some((page) => page.isError) &&
    agreesWithFrame(frame.data.frame, loadedUnitPages(pages));
  const version = isSettled
    ? [frame.data?.serial, ...pages.map((page) => (page.isError ? "-" : page.dataUpdatedAt))].join()
    : null;
  const latest = useRef(reads);
  latest.current = reads;
  useEffect(() => {
    if (version === null) return;
    if (isAgreed) {
      stage.may.queue = true;
      return;
    }
    if (!stage.may.queue) {
      change(() => ({ failedQueue: true }));
      return;
    }
    stage.may.queue = false;
    void latest.current.frame
      .refetch()
      .then(() => Promise.all(latest.current.pages.map((page) => page.refetch())));
  }, [version, isAgreed, stage.may, change]);

  const { before, after } = standing.near;
  useEffect(() => {
    if (before) reach("before");
    if (after) reach("after");
  }, [before, after, reach]);
}
