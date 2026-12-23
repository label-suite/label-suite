/**
 * What the workspace's page draws from (annotation-workspace-open ui-design
 * §畫面狀態): one screen, and for an open workspace one state for each part, so
 * a failure of one never hides the others.
 */
import type {
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceOutputTypeData,
  AnnotationWorkspacePrefillData,
  ItemFieldData,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";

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
      /** The item's fields, whole, in the task's order. */
      fields: readonly ItemFieldData[];
      /** What the output types start with; one that starts empty is not there, and why is not said. */
      prefills: readonly AnnotationWorkspacePrefillData[];
      /** The task's output types with their settings, in order. */
      outputTypes: readonly AnnotationWorkspaceOutputTypeData[];
      /** The names of a pair's texts; empty when the item is not a pair. */
      itemNames: readonly string[];
      /** Its own read has answered; false for one read ahead or kept from before. */
      confirmed: boolean;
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
      /** It cannot be opened with this address: the page goes to the list. */
      kind: "leave";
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
