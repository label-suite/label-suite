/**
 * What a project leader's workspace draws from (final-exceptions ui-design
 * §畫面狀態): one screen, and for an open one a state for each part, so a failure
 * of one never hides the others.
 */
import type {
  AnnotationWorkspaceOutputTypeData,
  ExceptionItemData,
  ExceptionPersonData,
  ReviewGuidelineGroupData,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";

import type { OpenGuidelines, PartFailed, QueueEdge } from "../workspace-model";
import type { WorkspaceNotice } from "../workspace-notice";

/** The exception in the middle. */
export type ExceptionState =
  | { kind: "loading" }
  | PartFailed
  | {
      /** The task has no output type, so there is nothing to settle. */
      kind: "incomplete";
    }
  | {
      kind: "ready";
      /** The key of what is kept of it (`unsaved-exceptions.ts`), from which everything is drawn. */
      key: string;
    };

/** The left column's rows, as far as they are loaded: one for each exception. */
export interface ExceptionRows {
  kind: "rows";
  /** The loaded rows, in order; those of one item stand together. */
  rows: readonly ExceptionItemData[];
  /** The ends at which a page is being read. */
  reading: Readonly<Record<QueueEdge, boolean>>;
  /** Reads the page at that end, if there is one; asking twice reads it once. */
  reach: (edge: QueueEdge) => void;
}

/** The left column's state. */
export type ExceptionQueueState = { kind: "loading" } | PartFailed | ExceptionRows;

/** What an exception is called. */
export interface ExceptionTitle {
  /** What the item of the dataset is called. */
  sampleId: string;
  /** Whose work it is. */
  annotator: ExceptionPersonData;
}

/** The workspace with one exception open. */
export interface OpenExceptionWorkspace {
  kind: "open";
  /** The task's name; it is not translated. */
  taskName: string;
  /** The stage of the address. */
  runType: AnnotationRunType;
  /** The task's output types with their settings, in order. */
  outputTypes: readonly AnnotationWorkspaceOutputTypeData[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** How many are left in the stage, those he cannot open yet included. */
  pendingCount: number;
  /** The version of the instructions, and what its files need. */
  guidelines: OpenGuidelines;
  /** The instructions for annotators, then those for reviewers. */
  guidelineGroups: readonly ReviewGuidelineGroupData[];
  /** What the exception in the address is called; null until it was read. */
  title: ExceptionTitle | null;
  /** The exception in the address; null while it names none. */
  exceptionId: string | null;
  /** The exception. */
  exception: ExceptionState;
  /** The left column. */
  queue: ExceptionQueueState;
  /** There is one before this that can be opened. */
  canGoBack: boolean;
  /** There is one after this that can be opened. */
  canGoOn: boolean;
  /** Moves one back or on, past those that cannot be opened. */
  step: (by: -1 | 1) => void;
  /** Moves to one of the left column. */
  pick: (exceptionId: string) => void;
  /** Reads the open one again, after somebody was first. */
  reload: () => void;
  isReloading: boolean;
}

/** Why the page goes. */
export interface Leaving {
  kind: "leave";
  /** What he is told where he comes to; null for nothing. */
  notice: WorkspaceNotice | null;
}

/** What the page draws under the breadcrumb. */
export type ExceptionScreen =
  | Leaving
  | { kind: "loading" }
  | {
      /** The task cannot be seen in this role. */
      kind: "notFound";
    }
  | {
      /** The platform has closed the project leader's cell. */
      kind: "denied";
    }
  | PartFailed
  | OpenExceptionWorkspace;
