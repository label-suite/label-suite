/**
 * The words for how far a task's reviews are (reviewer-list-summary design D7;
 * spec 04-01 §每個數字都要寫出計數主體與分母). The annotation list and the
 * dashboard (#736) show the same sentence, so it is put together here only.
 * Pure: the numbers are the platform's, and so is the kind of agreement; an
 * output type is never looked at (Hard Rule 5).
 */
import type { TFunction } from "i18next";

/** The separator between the parts of a summary. */
export const SUMMARY_SEPARATOR = " · ";

/** The agreement as the platform decided to give it. */
export interface AgreementFigure {
  /** One value, how many targets were met, or none that could be computed. */
  kind: "value" | "passed" | "unavailable";
  /** The value, not rounded; only for `value`. */
  value: number | null;
  /** How many targets were met; only for `passed`. */
  metCount: number | null;
  /** How many output types have a target; only for `passed`. */
  thresholdCount: number | null;
}

/** What the sentence is written from; `getReviewSummary` gives all of it. */
export interface ReviewFigures {
  /** All review units, the denominator. */
  unitCount: number;
  /** The units nobody has reviewed yet. */
  pendingCount: number;
  /** The units in dispute. */
  disputedCount: number;
  /** The agreement; none when it applies to no output type. */
  agreement: AgreementFigure | null;
}

/** Numbers as brand.md writes them, the same in both languages. */
const COUNT = new Intl.NumberFormat("en-US");

/** Two decimals, rounded as the task detail page does; `toFixed` writes 0.745 as 0.74. */
const TWO_DECIMALS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * A count with a comma between thousands: 1,248.
 *
 * @param value A whole number.
 */
export function groupedCount(value: number): string {
  return COUNT.format(value);
}

/**
 * 「任務覆蓋 3 / 4 個審核單位」: how many units have left the waiting state, with
 * what is counted and out of how many. The progress bar is read out as this.
 *
 * @param figures The units.
 * @param t The translation function of `common`.
 */
export function coverageText(
  { unitCount, pendingCount }: Pick<ReviewFigures, "unitCount" | "pendingCount">,
  t: TFunction<"common">,
): string {
  return t("reviewSummary.coverage", {
    n: groupedCount(unitCount - pendingCount),
    total: groupedCount(unitCount),
  });
}

/** The agreement's part, by the kind the platform gave; none when nothing applies. */
function agreementText(agreement: AgreementFigure | null, t: TFunction<"common">): string | null {
  if (agreement === null) return null;
  const { kind, value, metCount, thresholdCount } = agreement;
  if (kind === "value" && value !== null) {
    return t("reviewSummary.agreement", { value: TWO_DECIMALS.format(value) });
  }
  if (kind === "passed" && metCount !== null && thresholdCount !== null) {
    return t("reviewSummary.agreementPassed", { n: metCount, total: thresholdCount });
  }
  return t("reviewSummary.agreementUnavailable");
}

/**
 * The reviewer's summary of a task: the coverage, then what waits and what is
 * in dispute (each only when there is any), then the agreement.
 *
 * @param figures The platform's numbers.
 * @param t The translation function of `common`.
 */
export function reviewSummaryText(figures: ReviewFigures, t: TFunction<"common">): string {
  const { pendingCount, disputedCount, agreement } = figures;
  return [
    coverageText(figures, t),
    pendingCount > 0 ? t("reviewSummary.pending", { n: groupedCount(pendingCount) }) : null,
    disputedCount > 0 ? t("reviewSummary.disputed", { n: groupedCount(disputedCount) }) : null,
    agreementText(agreement, t),
  ]
    .filter((part) => part !== null)
    .join(SUMMARY_SEPARATOR);
}
