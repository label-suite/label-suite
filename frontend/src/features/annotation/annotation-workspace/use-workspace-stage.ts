/**
 * What the workspace remembers while one task, role and stage is open: the
 * course of its reads, the pages of the left column on the screen, what has
 * failed for good, and whether the task was lost. Another task, role or stage
 * starts from nothing, so nothing of the former one is ever judged or drawn.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import type { WorkspaceScope } from "./annotation-workspace-cache";
import { WorkspaceCourse, type CoursePart } from "./workspace-course";
import { cachedPageOf, cachedSerial } from "./workspace-reads";
import type { PageRange } from "./workspace-rules";

/** Why nothing of the task may be shown any more. */
export type Refusal = "notFound" | "denied";

/** What is remembered. */
export interface Stage {
  /** The task, the role and the stage it belongs to. */
  id: string;
  /** Decides what is read again. */
  course: WorkspaceCourse;
  /** The pages of the left column on the screen; null until a place is known. */
  range: PageRange | null;
  /** Counts how often all loaded pages were dropped, so the page is drawn again after each. */
  drops: number;
  /** The item whose reading again was used up. */
  failedItem: string | null;
  /** The left column's reading again was used up. */
  failedQueue: boolean;
  /** Set once the task may not be read any more; it stays until the page is entered again. */
  refusal: Refusal | null;
}

/** Changes a stage; it is not called for a stage that has ended. */
export type ChangeStage = (change: (stage: Stage) => Partial<Stage>) => void;

/** The stage of the scope, and the way to change it. */
export function useWorkspaceStage(
  scope: WorkspaceScope,
  language: string,
  sample: string,
): [Stage, ChangeStage] {
  const client = useQueryClient();
  const id = JSON.stringify([scope.taskId, scope.role, scope.runType]);

  const begin = (): Stage => {
    const page = cachedPageOf(client, scope, language, sample);
    return {
      id,
      course: new WorkspaceCourse(sample, cachedSerial(client, scope)),
      range: page === null ? null : { first: page, last: page },
      drops: 0,
      failedItem: null,
      failedQueue: false,
      refusal: null,
    };
  };
  const [kept, setKept] = useState(begin);
  let stage = kept;
  if (kept.id !== id) {
    stage = begin();
    setKept(stage);
  }

  const change = useCallback<ChangeStage>(
    (change) => {
      setKept((now) => (now.id === id ? { ...now, ...change(now) } : now));
    },
    [id],
  );
  return [stage, change];
}

/** Marks a part as failed for good. */
export function failPart(part: CoursePart, sample: string): Partial<Stage> {
  return part === "item" ? { failedItem: sample } : { failedQueue: true };
}
