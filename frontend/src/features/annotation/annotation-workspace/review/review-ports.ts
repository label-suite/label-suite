/**
 * Where what was sent of a unit leads, a review or a ruling, and how a notice
 * names a unit he has left (annotation-review-submission ui-design §寫入的結果;
 * annotation-arbitration ui-design §寫入的結果).
 */
import type { TFunction } from "i18next";

import type { ReviewSubmissionData } from "@/api/generated/label-suite.schemas";

import type { WorkspaceNotice } from "../workspace-notice";
import type { DraftOutcomes } from "./review-model";
import type { KeptReview } from "./review-snapshot";
import { unitName } from "./unit-name";

type T = TFunction<"annotationWorkspace">;

/** The unit the platform gives next. */
export type NextUnit = NonNullable<ReviewSubmissionData["actionable"]["next"]>;

/** What a result may do with the workspace. */
export interface ReviewPorts extends Pick<DraftOutcomes, "owed" | "denied" | "gone" | "taken"> {
  /** He stays with the unit, and the focus goes to what became of it. */
  stay: (unitId: string) => void;
  /** Goes on to the unit the platform gives next. */
  goOn: (next: NextUnit) => void;
  /** Nothing is left for him to review: goes to the list, which says why. */
  finish: (unitId: string, hasBlocked: boolean) => void;
}

/** Where he goes once his review, or his ruling, stands: he stays with a unit it settled. */
export function followStanding(
  { state, actionable: { next, hasBlocked } }: ReviewSubmissionData,
  unitId: string,
  ports: ReviewPorts,
): void {
  if (state === "finalized") ports.stay(unitId);
  else if (next === null) ports.finish(unitId, hasBlocked);
  else ports.goOn(next);
}

/** A notice about a unit he has left begins with its name. */
export function named(notice: WorkspaceNotice, { title }: KeptReview, t: T): WorkspaceNotice {
  const place = t("review.place", { unit: unitName(title, t) });
  return { ...notice, message: t("review.notice.of", { place, message: notice.message }) };
}
