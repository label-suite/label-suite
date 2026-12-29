/**
 * The two reasons of a review for which an answer cannot be changed, and all
 * that is said of each (annotation-answer-lock ui-design §每一種原因, §字面).
 * This is the only place that goes from a reason to its words and its colour.
 * That the round has ended is a line above the buttons, not one of these.
 */
import type { TFunction } from "i18next";

import type { AnnotationAnswerData } from "@/api/generated/label-suite.schemas";

import type { WorkspaceNotice } from "../workspace-notice";

/** Why the platform says that an answer cannot be changed now; null when it can. */
export type AnswerLock = AnnotationAnswerData["lock"];

/** A lock that a review brought. */
export type ReviewLock = Exclude<AnswerLock, "round_closed" | null>;

/** The colour of a lock: in its notice, at its padlock and in what is told of it. */
export const LOCK_TONES = {
  finalized: "info",
  in_review: "warning",
} as const satisfies Record<ReviewLock, WorkspaceNotice["variant"]>;

/** The lock a review brought; null for any other reason and for none. */
export function reviewLockOf(lock: AnswerLock): ReviewLock | null {
  return lock === "round_closed" ? null : lock;
}

/** What is told when he tries to save or submit an answer that is locked. */
export function lockedNotice(
  lock: ReviewLock,
  t: TFunction<"annotationWorkspace">,
): WorkspaceNotice {
  return { variant: LOCK_TONES[lock], message: t(`lock.${lock}.refused`) };
}

/** The same when something he had not saved is gone with it. */
export function lockLostNotice(
  lock: ReviewLock,
  t: TFunction<"annotationWorkspace">,
): WorkspaceNotice {
  const refused = t(`lock.${lock}.refused`);
  return { variant: LOCK_TONES[lock], message: t("lock.notStored", { refused }) };
}

/** The id of the title of the lock's notice with the id `id`. */
export function lockTitleId(id: string): string {
  return `${id}-title`;
}

/** The id of the text of the lock's notice with the id `id`. */
export function lockTextId(id: string): string {
  return `${id}-text`;
}

/**
 * The ids of the title and of the text of a notice. The two are named and not
 * the notice, which has a name of its own: by some rules that name is all that
 * a description made of it says.
 */
export function lockReasonIds(id: string): string {
  return `${lockTitleId(id)} ${lockTextId(id)}`;
}
