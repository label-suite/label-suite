/**
 * What the reviewer's workspace draws from (annotation-review-unit ui-design
 * §畫面狀態): one screen, and for an open one a state for each part, so a
 * failure of one never hides the others.
 */
import type {
  AnnotationWorkspaceOutputTypeData,
  ReviewCurrentUnitData,
  ReviewGuidelineGroupData,
  ReviewWorkspaceUnitData,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType, ListNotice } from "@/lib/annotation-address";

import type { OpenGuidelines, PartFailed, QueueEdge } from "../workspace-model";
import type { UnitTitle } from "./review-snapshot";

/** The unit in the middle. */
export type UnitState =
  | { kind: "loading" }
  | PartFailed
  | {
      /** The task has no output type, so there is nothing to review. */
      kind: "incomplete";
    }
  | {
      /** The annotator has not submitted anything, so there is nothing to read. */
      kind: "empty";
      /** What the screen says instead. */
      branch: NonNullable<ReviewCurrentUnitData["branch"]>;
    }
  | {
      kind: "ready";
      /** The key of what is kept of it (`unsaved-reviews.ts`), from which everything is drawn. */
      key: string;
    };

/** The left column's rows, as far as they are loaded: one for each unit. */
export interface UnitRows {
  kind: "rows";
  /** The loaded rows, in order and without a gap; those of one item stand together. */
  rows: readonly ReviewWorkspaceUnitData[];
  /** The ends at which a page is being read. */
  reading: Readonly<Record<QueueEdge, boolean>>;
  /** Reads the page at that end, if there is one; asking twice reads it once. */
  reach: (edge: QueueEdge) => void;
}

/** The left column's state. */
export type UnitQueueState = { kind: "loading" } | PartFailed | UnitRows;

/** The workspace with one unit open. */
export interface OpenReviewWorkspace {
  kind: "open";
  /** The task's name; it is not translated. */
  taskName: string;
  /** The stage of the address. */
  runType: AnnotationRunType;
  /** The round of a dry run; null for the official one. */
  roundNo: number | null;
  /** The task's output types with their settings, in order. */
  outputTypes: readonly AnnotationWorkspaceOutputTypeData[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** How many units are in his left column. */
  unitCount: number;
  /** How many of them he has submitted a review of. */
  submittedCount: number;
  /** The version of the instructions, and what its files need. */
  guidelines: OpenGuidelines;
  /** The instructions for annotators, then those for reviewers. */
  guidelineGroups: readonly ReviewGuidelineGroupData[];
  /** What the unit in the address is called. */
  title: UnitTitle;
  /** The unit in the address; null when nothing was submitted for it. */
  unitId: string | null;
  /** The unit. */
  unit: UnitState;
  /** The left column. */
  queue: UnitQueueState;
  /** There is a unit before this one that can be opened. */
  canGoBack: boolean;
  /** There is a unit after this one that can be opened. */
  canGoOn: boolean;
  /** Moves one unit back or on, past those that cannot be opened. */
  step: (by: -1 | 1) => void;
  /** Moves to a unit of the left column. */
  pick: (unitId: string) => void;
}

/** What the page draws under the breadcrumb. */
export type ReviewScreen =
  | {
      /** It cannot be opened with this address: the page goes to the list. */
      kind: "leave";
      /** What the list says about it; null for nothing. */
      notice: ListNotice | null;
    }
  | { kind: "loading" }
  | {
      /** The task cannot be seen in this role. */
      kind: "notFound";
    }
  | {
      /** The platform has closed the reviewer's cell. */
      kind: "denied";
    }
  | PartFailed
  | OpenReviewWorkspace;

/** What a refused save says about more than its own decisions. */
export interface DraftOutcomes {
  /** He has to annotate the item himself first: nothing of the task stays here. */
  owed: () => void;
  /** The platform has closed the reviewer's cell. */
  denied: () => void;
  /** The unit is not in the run, or the task cannot be seen: only the frame says which. */
  gone: () => void;
  /** The unit is not his to review now: what he held of it goes, and it is read again. */
  taken: (key: string) => void;
}

/** The same for a review that was sent. */
export interface ReviewOutcomes extends DraftOutcomes {
  /** Nothing is left for him to review. */
  finished: () => void;
}
