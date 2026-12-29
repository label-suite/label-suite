/** Opens a unit in the store and draws what a test asks for with it, as the page does. */
import type { ItemFieldData, ReviewedOutputData } from "@/api/generated/label-suite.schemas";

import { answerItem, type OutputType } from "../answering/answer-blocks";
import { input } from "../answering/answering-fixtures.test-helper";
import type { ReviewStart } from "./review-snapshot";
import { unitData, unitIdOf } from "./review-unit-data.test-helper";
import { openReview, reviewKey } from "./unsaved-reviews";

/** The key of the unit a test opens. */
export const REVIEW_KEY = reviewKey({
  tabId: "tab-a",
  taskId: "task-1",
  runType: "dry_run",
  unitId: unitIdOf(1),
});

/** What {@link openUnit} may change. */
export interface UnitOptions extends Partial<
  Omit<ReviewStart["unit"], "fields" | "answer" | "unitId" | "datasetItemId">
> {
  /** The item's fields; one sentence by default. */
  fields?: ItemFieldData[];
  /** The names of a pair. */
  itemNames?: readonly string[];
}

/** Opens a unit with these answers under review. */
export function openUnit(
  outputTypes: readonly OutputType[],
  outputs: ReviewedOutputData[],
  options: UnitOptions = {},
): void {
  const { fields = [input("text", "台積電在台北設廠")], itemNames = [], ...more } = options;
  const unit = unitData({ fields, answer: { revision: "answer-1", outputs }, ...more });
  openReview(REVIEW_KEY, {
    unit,
    settings: "settings",
    outputTypes,
    item: answerItem(fields, itemNames),
    title: {
      sampleId: "s-1",
      annotator: { annotatorId: "m-1", name: "王小明", code: null },
    },
    position: 1,
  });
}
