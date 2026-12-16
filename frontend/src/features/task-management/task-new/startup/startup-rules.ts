/**
 * Step three's pure rules (design D6; clarification Q3, Q7, Q10): the sample
 * count prefilled from the dataset's total and the chosen categories' dry-run
 * ratios, and the check that blocks 「下一步」. The ratios come only from the
 * creation options (Hard Rule 5); nothing here holds a number of its own.
 */

/** What the sample count as typed amounts to. */
export type SamplingCheck = "ok" | "blank" | "belowOne" | "notLess";

const WHOLE_NUMBER = /^-?\d+$/;

/**
 * The prefilled sample count: the total times the highest ratio, rounded.
 * Without a ratio it is 0, which the check then blocks.
 */
export function prefillSampling(total: number, ratios: readonly number[]): number {
  if (ratios.length === 0) return 0;
  return Math.round(total * Math.max(...ratios));
}

/**
 * Checks the sample count as typed against the dataset's total: blank or not
 * a whole number (`2.5`, `1e2`), below 1, or not less than the total.
 */
export function checkSampling(raw: string, total: number): SamplingCheck {
  if (!WHOLE_NUMBER.test(raw)) return "blank";
  const value = Number(raw);
  if (value < 1) return "belowOne";
  return value >= total ? "notLess" : "ok";
}
