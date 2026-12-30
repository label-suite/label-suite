/**
 * What the reviewer's workspace remembers while one task and stage is open:
 * the pages of the left column on the screen, the unit he moved to, what has
 * failed for good, and why nothing may be shown any more. Another task or stage
 * starts from nothing, so nothing of the former one is ever drawn.
 */
import { useCallback, useState } from "react";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { PageRange } from "../workspace-rules";
import type { UnitPlace } from "./review-rules";

/**
 * Why nothing of the task may be shown any more; `owed` is an item he has to
 * annotate first, and `finished` that nothing is left for him to review.
 */
export type ReviewClosure = "notFound" | "denied" | "owed" | "finished";

/** What may be read again without being asked: once each, until it went well. */
export interface ReadAgain {
  unit: boolean;
  queue: boolean;
  /** The frame, for an address nothing else knows. */
  frame: boolean;
}

/** What is remembered. */
export interface ReviewStage {
  /** The task and the stage it belongs to. */
  id: string;
  /** The pages of the left column on the screen; null until a place is known. */
  range: PageRange | null;
  /** The place he moved to last. */
  moved: UnitPlace | null;
  /** The unit whose reading again was used up. */
  failedUnit: string | null;
  /** The left column's reading again was used up. */
  failedQueue: boolean;
  /** Set once nothing may be shown any more; it stays until the page is entered again. */
  closed: ReviewClosure | null;
  /** The same object while the stage is, for it says nothing to the screen. */
  may: ReadAgain;
}

/** Changes a stage; it is not called for a stage that has ended. */
export type ChangeReviewStage = (change: (stage: ReviewStage) => Partial<ReviewStage>) => void;

function begin(id: string): ReviewStage {
  return {
    id,
    range: null,
    moved: null,
    failedUnit: null,
    failedQueue: false,
    closed: null,
    may: { unit: true, queue: true, frame: true },
  };
}

/** The stage of the scope, and the way to change it. */
export function useReviewStage({
  taskId,
  runType,
}: WorkspaceScope): [ReviewStage, ChangeReviewStage] {
  const id = JSON.stringify([taskId, runType]);
  const [kept, setKept] = useState(() => begin(id));
  let stage = kept;
  if (kept.id !== id) {
    stage = begin(id);
    setKept(stage);
  }
  const change = useCallback<ChangeReviewStage>(
    (by) => {
      setKept((now) => (now.id === id ? { ...now, ...by(now) } : now));
    },
    [id],
  );
  return [stage, change];
}
