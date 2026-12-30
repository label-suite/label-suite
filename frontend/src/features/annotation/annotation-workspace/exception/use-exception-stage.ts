/**
 * What a project leader's workspace remembers while one task and stage is open:
 * the pages of the left column on the screen, the exception that cannot be read,
 * and why nothing may be shown any more. Another task or stage starts from
 * nothing.
 */
import { useCallback, useState } from "react";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { PageRange } from "../workspace-rules";
import type { Leaving } from "./exception-model";

/** Why nothing of the task may be shown any more. */
export type ExceptionClosure = Leaving | { kind: "notFound" } | { kind: "denied" };

/** What is remembered. */
export interface ExceptionStage {
  /** The task and the stage it belongs to. */
  id: string;
  /** The pages of the left column on the screen; null until a place is known. */
  range: PageRange | null;
  /** The exception that was refused, and nothing says where to go instead. */
  failed: string | null;
  /** The open exception, once it is known that others have settled it; he stays at it. */
  settled: string | null;
  /** The open exception, when the left column does not have it and its place could not be read. */
  lost: string | null;
  /** Set once nothing may be shown any more; it stays until the page is entered again. */
  closed: ExceptionClosure | null;
  /** The left column may be read again without being asked: once, until it agreed with the frame. */
  may: { agree: boolean };
}

/** Whether it is known that the open exception's place could not be read. */
export function isLost({ lost }: ExceptionStage, exceptionId: string | null): boolean {
  return exceptionId !== null && lost === exceptionId;
}

/** Changes a stage; it is not called for a stage that has ended. */
export type ChangeExceptionStage = (
  change: (stage: ExceptionStage) => Partial<ExceptionStage>,
) => void;

const begin = (id: string): ExceptionStage => ({
  ...{
    id,
    range: null,
    failed: null,
    settled: null,
    lost: null,
    closed: null,
    may: { agree: true },
  },
});

/** The stage of the scope, and the way to change it. */
export function useExceptionStage({
  taskId,
  runType,
}: WorkspaceScope): [ExceptionStage, ChangeExceptionStage] {
  const id = JSON.stringify([taskId, runType]);
  const [kept, setKept] = useState(() => begin(id));
  let stage = kept;
  if (kept.id !== id) {
    stage = begin(id);
    setKept(stage);
  }
  const change = useCallback<ChangeExceptionStage>(
    (by) => {
      setKept((now) => (now.id === id ? { ...now, ...by(now) } : now));
    },
    [id],
  );
  return [stage, change];
}
