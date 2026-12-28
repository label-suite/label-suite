/**
 * What the reviewer's workspace draws from (annotation-review-unit ui-design
 * §畫面狀態): one screen, and for an open one a state for each part, so a
 * failure of one never hides the others.
 */
import type { ReviewCurrentUnitData } from "@/api/generated/label-suite.schemas";

import type { PartFailed } from "../workspace-model";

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
