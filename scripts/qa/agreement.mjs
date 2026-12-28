// agreement.mjs — the agreement and the number of disputes the QA design should give (#1489).
//
// This is a second implementation on purpose. It is written from the published definition and
// shares nothing with backend/app/modules/task/iaa_measures, which is what it is there to check:
//
//   Krippendorff, K. (2011). Computing Krippendorff's Alpha-Reliability.
//   https://repository.upenn.edu/asc_papers/43
//
// scripts/tests/qa-agreement.test.mjs holds it to the worked examples of that paper.

/**
 * Krippendorff's alpha for nominal values, from the coincidence matrix.
 *
 * @param {readonly (readonly (string | null | undefined)[])[]} units one list per unit with each
 *   coder's value; null or undefined where a coder gave none. The order inside a unit is irrelevant
 * @returns {number | null} null when nothing can be compared, or every comparable value is the same
 */
export function nominalAlpha(units) {
  const totals = new Map();
  let pairable = 0;
  let disagreeing = 0;
  for (const unit of units) {
    const values = unit.filter((value) => value !== null && value !== undefined);
    // A value nobody else can be compared with says nothing about agreement.
    if (values.length < 2) continue;
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    for (const [value, count] of counts) {
      totals.set(value, (totals.get(value) ?? 0) + count);
      // Every ordered pair of this value with a different one, weighted by 1 / (m - 1).
      disagreeing += (count * (values.length - count)) / (values.length - 1);
    }
    pairable += values.length;
  }
  if (pairable < 2) return null;
  let expected = 0;
  for (const count of totals.values()) expected += count * (pairable - count);
  if (expected === 0) return null;
  // 1 - observed / expected, with observed = d / n and expected = e / (n (n - 1)).
  return 1 - ((pairable - 1) * disagreeing) / expected;
}

/**
 * What the design should give for the items a round really drew.
 *
 * A review unit is one annotator's answer to one item. The reviewer of the design keeps an answer
 * that equals the standard one and corrects every other one, and a corrected single label is
 * exactly one dispute, so the disputes are the answers that differ from the standard answer.
 *
 * @param {readonly { no: number, gold: string, answers: Record<string, string> }[]} drawn
 * @param {number} threshold the agreement the task asks for
 */
export function expectedOutcome(drawn, threshold = 0.8) {
  const alpha = nominalAlpha(drawn.map((item) => Object.values(item.answers)));
  const wrong = drawn.map((item) => ({
    no: item.no,
    annotators: Object.keys(item.answers).filter((key) => item.answers[key] !== item.gold),
  }));
  const disputed = wrong.filter(({ annotators }) => annotators.length > 0);
  return {
    items: drawn.length,
    submissions: drawn.reduce((sum, item) => sum + Object.keys(item.answers).length, 0),
    itemsWithDisagreement: drawn
      .filter((item) => new Set(Object.values(item.answers)).size > 1)
      .map((item) => item.no),
    alpha,
    alphaShown: alpha === null ? "無法計算" : alpha.toFixed(2),
    threshold,
    verdict: alpha === null ? "無法判定" : alpha >= threshold ? "已通過" : "未通過",
    disputes: disputed.reduce((sum, { annotators }) => sum + annotators.length, 0),
    disputedItems: disputed,
  };
}
