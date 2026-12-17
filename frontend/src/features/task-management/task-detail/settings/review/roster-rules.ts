/**
 * The review settings' roster rules (task-members-settings design D6, D14;
 * ui-design §元件樹 ReviewSettingsEditor; spec task-settings 「審核設定的編輯」
 * 「審核設定的編輯在畫面上擋下並說明空狀態與失效的人選」). Pure functions over
 * membership ids; the lists keep the order the roster read gave.
 */

/** The review roster as edited: membership ids, in the eligible order. */
export interface ReviewValues {
  /** The reviewers ticked. */
  reviewers: readonly string[];
  /** Those of them also ticked as arbiters. */
  arbiters: readonly string[];
}

/** What the screen says under the reviewer list. */
export type ReviewListError = "required" | "noPlainReviewer" | "rosterChanged";

/** `ids` as a list in `order`, each once. */
function inOrder(ids: ReadonlySet<string>, order: readonly string[]): string[] {
  return order.filter((id) => ids.has(id));
}

/** The result of ticking or unticking a reviewer. */
export interface ReviewerToggle {
  /** The roster after the change. */
  values: ReviewValues;
  /** True when unticking the reviewer also unticked them as an arbiter. */
  droppedArbiter: boolean;
}

/**
 * Ticks or unticks reviewer `id`; unticking a reviewer who is also an arbiter
 * unticks the arbiter too (spec 03-03 §邊界情況「把一個同時是仲裁者的人取消
 * 審核員勾選」).
 */
export function toggleReviewer(
  values: ReviewValues,
  id: string,
  on: boolean,
  order: readonly string[],
): ReviewerToggle {
  const reviewers = new Set(values.reviewers);
  if (on) reviewers.add(id);
  else reviewers.delete(id);
  const droppedArbiter = !on && values.arbiters.includes(id);
  const arbiters = values.arbiters.filter((each) => reviewers.has(each));
  return { values: { reviewers: inOrder(reviewers, order), arbiters }, droppedArbiter };
}

/** Ticks or unticks `id` as an arbiter; only a ticked reviewer can be one. */
export function toggleArbiter(
  values: ReviewValues,
  id: string,
  on: boolean,
  order: readonly string[],
): ReviewValues {
  if (!values.reviewers.includes(id)) return values;
  const arbiters = new Set(values.arbiters);
  if (on) arbiters.add(id);
  else arbiters.delete(id);
  return { reviewers: values.reviewers, arbiters: inOrder(arbiters, order) };
}

/** The arbiter choices: only the reviewers ticked, in the eligible order. */
export function arbiterChoices<T extends { membershipId: string }>(
  eligible: readonly T[],
  values: ReviewValues,
): T[] {
  return eligible.filter((entry) => values.reviewers.includes(entry.membershipId));
}

/**
 * The screen's check on 「儲存」: none ticked, or every ticked reviewer is an
 * arbiter (the set of reviewers minus the arbiters is empty).
 */
export function checkRoster(values: ReviewValues): ReviewListError | null {
  if (values.reviewers.length === 0) return "required";
  const arbiters = new Set(values.arbiters);
  const plain = values.reviewers.filter((id) => !arbiters.has(id));
  return plain.length === 0 ? "noPlainReviewer" : null;
}

/** `values` without anyone no longer in `eligible`, as after a stale save. */
export function keepEligible(values: ReviewValues, eligible: readonly string[]): ReviewValues {
  const live = new Set(eligible);
  return {
    reviewers: values.reviewers.filter((id) => live.has(id)),
    arbiters: values.arbiters.filter((id) => live.has(id)),
  };
}
