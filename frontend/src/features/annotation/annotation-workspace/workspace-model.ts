/**
 * What the workspace's page draws from (annotation-workspace-open ui-design
 * §畫面狀態): one screen, and for an open workspace one state for each part, so
 * a failure of one never hides the others.
 */
import type {
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceOutputTypeData,
  GuidelineFileData,
} from "@/api/generated/label-suite.schemas";
import type { ApiFetchOptions } from "@/api/mutator";
import type { AnnotationRunType } from "@/lib/annotation-address";

import type { ItemReading, WorkspaceScope } from "./annotation-workspace-cache";
import type { GuidelineFile } from "./guideline-files-context";

/** A part that could not be read. */
export interface PartFailed {
  kind: "failed";
  /** Reads the part again. */
  retry: () => void;
  /** A retry is under way. */
  retrying: boolean;
}

/** The question card's state. */
export type QuestionState =
  | { kind: "loading" }
  | PartFailed
  | {
      /** The task has no output type, so there is nothing to answer. */
      kind: "incomplete";
    }
  | {
      kind: "ready";
      /** The item: its fields, whole, what it is prefilled with, and his own answer. */
      reading: ItemReading;
      /** The task's output types with their settings, in order. */
      outputTypes: readonly AnnotationWorkspaceOutputTypeData[];
      /** The names of a pair's texts; empty when the item is not a pair. */
      itemNames: readonly string[];
      /** Its own read has answered; false for one read ahead or kept from before. */
      confirmed: boolean;
      /**
       * It is submitted and was not read since he came to it: a review may have
       * locked it meanwhile, so it can be looked at and not changed.
       */
      isHeld: boolean;
    };

/** Which end of the left column. */
export type QueueEdge = "before" | "after";

/** The left column's rows, as far as they are loaded. */
export interface QueueRows {
  kind: "rows";
  /** The loaded rows, in order and without a gap. */
  rows: readonly AnnotationWorkspaceItemData[];
  /** The ends at which a page is being read. */
  reading: Readonly<Record<QueueEdge, boolean>>;
  /** Reads the page at that end, if there is one; asking twice reads it once. */
  reach: (edge: QueueEdge) => void;
}

/** The left column's state. */
export type QueueState = { kind: "loading" } | PartFailed | QueueRows;

/** What a frame that was read again says. */
export interface Rechecked {
  /** It was read; false when no answer came, so nothing of it is news. */
  isRead: boolean;
  /** The task may still be seen in this role. */
  isSeen: boolean;
  /** The version of the instructions now. */
  guidelineId: string | null;
}

/** Where a role reads its files. */
export interface GuidelineSource {
  /** Tells a file from every other one of the same version. */
  placeOf: (file: GuidelineFile) => number | string;
  /** The address of a file, without the server and the query. */
  pathOf: (taskId: string, file: GuidelineFile) => string;
  /** Asks for a file of a version. */
  read: (
    { taskId, runType }: WorkspaceScope,
    file: GuidelineFile,
    guidelineId: string,
    options: ApiFetchOptions,
    signal: AbortSignal,
  ) => Promise<Blob>;
}

/** The version of the instructions the workspace is open with, and what its files need. */
export interface OpenGuidelines {
  /** What the files are read for. */
  scope: WorkspaceScope;
  /** The version; it goes with every request for a file and is only compared. */
  guidelineId: string | null;
  /** The instructions as they were written; empty for none. */
  text: string;
  /** The files, in the order they were uploaded. */
  files: readonly GuidelineFileData[];
  /** He has to confirm that he read this version before he starts. */
  isConfirmationRequired: boolean;
  /** Where the files are read; an annotator's own place when it is left out. */
  source?: GuidelineSource;
  /** Reads the frame again, once for all who ask. */
  recheck: () => Promise<Rechecked>;
  /** The platform has closed the annotator's cell: nothing of the task is shown any more. */
  deny: () => void;
}

/** The workspace with one item open. */
export interface OpenWorkspace {
  kind: "open";
  /** The task's name; it is not translated. */
  taskName: string;
  /** The stage of the address. */
  runType: AnnotationRunType;
  /** The item in the address. */
  sample: string;
  /** Its place in his own share, from 1; null while it is not known. */
  position: number | null;
  /** How many items are his. */
  itemCount: number;
  /** How many of them he has submitted. */
  submittedCount: number;
  /** The instructions for annotators; empty for none. */
  guidelineText: string;
  /** The version of the instructions with its files. */
  guidelines: OpenGuidelines;
  /** The question card. */
  question: QuestionState;
  /** The left column. */
  queue: QueueState;
  /** The item before this one; null at the first one and while it is not known. */
  previous: string | null;
  /** The item after this one; null at the last one and while it is not known. */
  next: string | null;
  /** Moves one item back or on; does nothing where there is none. */
  step: (by: -1 | 1) => void;
  /** Moves to an item of the left column. */
  pick: (datasetItemId: string) => void;
}

/** What the page draws under the breadcrumb. */
export type WorkspaceScreen =
  | {
      /** It cannot be opened with this address, or all of it is submitted: the page goes to the list. */
      kind: "leave";
      /** All of it is submitted, so what he changed since in other items may stay in the tab. */
      isDone?: boolean;
    }
  | { kind: "loading" }
  | {
      /** The task cannot be seen in this role. */
      kind: "notFound";
    }
  | {
      /** The platform has closed the annotator's cell. */
      kind: "denied";
    }
  | PartFailed
  | OpenWorkspace;
