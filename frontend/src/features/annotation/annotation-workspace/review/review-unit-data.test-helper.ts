/**
 * One review unit as `getReviewWorkspaceUnit` gives it (annotation-review-unit
 * api-contract.md), for the tests beside it. It is built with the generated
 * types, so a renamed field fails the type check. Every text is made up, and
 * none of it is a ground truth (Hard Rule 6).
 */
import type {
  ReviewDecisionData,
  ReviewWorkspaceUnitContentData,
  ReviewedOutputData,
} from "@/api/generated/label-suite.schemas";

import type { OutputType } from "../answering/answer-blocks";
import { FREE_TEXT, SINGLE, input } from "../answering/answering-fixtures.test-helper";

/** The mark of an answer: 64 digits that differ with `seed` (FNV-1a, eight times over). */
export function markOf(seed: string): string {
  return Array.from({ length: 8 }, (_, round) => {
    let hash = 0x811c9dc5 ^ round;
    for (const each of seed) hash = Math.imul(hash ^ (each.codePointAt(0) ?? 0), 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, "0");
  }).join("");
}

/** What the annotator submitted for one output type. */
export function reviewed(
  output: Pick<OutputType, "key">,
  value: ReviewedOutputData["value"],
  more: Partial<ReviewedOutputData> = {},
): ReviewedOutputData {
  const mark = markOf(JSON.stringify([output.key, value, more.bypassReason]));
  return {
    outputType: output.key,
    value,
    bypassed: false,
    bypassReason: "",
    answerMark: mark,
    ...more,
  };
}

/** One saved decision. */
export function decision(
  output: Pick<OutputType, "key">,
  made: ReviewDecisionData["decision"],
  more: Partial<ReviewDecisionData> = {},
): ReviewDecisionData {
  return { outputType: output.key, decision: made, reason: "", edited: false, ...more };
}

/** The unit's id by its number. */
export function unitIdOf(n: number): string {
  return `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** 「negative」 and a text, to be reviewed. */
export function unitData(
  more: Partial<ReviewWorkspaceUnitContentData> = {},
): ReviewWorkspaceUnitContentData {
  return {
    unitId: unitIdOf(1),
    datasetItemId: "d0000000-0000-4000-8000-000000000001",
    state: "pending",
    branch: "reviewable",
    fields: [input("text", "CANARY-題目 1")],
    answer: {
      revision: "answer-1",
      outputs: [
        reviewed(SINGLE, { paths: [["negative"]] }),
        reviewed(FREE_TEXT, { text: "CANARY-原來的回答" }),
      ],
    },
    entities: [],
    draft: { revision: "none", outdatedCount: 0, decisions: [] },
    reviewRevision: null,
    review: null,
    route: null,
    ruledAs: null,
    finalCard: null,
    arbitration: null,
    ruling: null,
    ...more,
  };
}
