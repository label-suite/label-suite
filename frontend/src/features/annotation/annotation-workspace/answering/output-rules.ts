/**
 * The settings of an output type as a prefill and an answer are compared with
 * them. How a setting is read is shared with New Task
 * (`answer-controls/answer-settings`); this only puts them together.
 */
import {
  allowsOverlap,
  dimensionSettings,
  labelSettings,
  numberSetting,
  relationTypeSettings,
  treeOptions,
} from "@/components/answer-controls/answer-settings";
import { usableRange } from "@/components/answer-controls/dimension-range";

import type { AnswerItem, OutputType } from "./answer-blocks";
import type { AnswerContext, PlacedSpan } from "./answer-values";
import type { OutputRules } from "./read-prefill";

/** Reads what a prefill and an answer of `output` have to fit. */
export function rulesOf({ fields, settings }: OutputType, item: AnswerItem): OutputRules {
  return {
    texts: item.inputs.map(({ text }) => text),
    isPair: item.isPair,
    labels: labelSettings(fields, settings).map(({ name }) => name),
    nodes: treeOptions(fields, settings).map(({ id, idPath }) => ({ id, path: idPath })),
    limit: numberSetting(fields, settings),
    // The platform refuses a task whose dimension has no range, so none is left out here.
    dimensions: dimensionSettings(fields, settings).flatMap(({ name, ...bounds }) => {
      const range = usableRange(bounds);
      return range === null || typeof name !== "string" ? [] : [{ name, ...range }];
    }),
    relationTypes: relationTypeSettings(fields, settings),
    allowsOverlap: allowsOverlap(fields, settings),
  };
}

/**
 * What an output type's value is written to its stored form and read from it with.
 *
 * @param output The output type.
 * @param item The item.
 * @param entities The entities the ends of its relations may be, with their types.
 */
export function contextOf(
  output: OutputType,
  item: AnswerItem,
  entities: readonly PlacedSpan[],
): AnswerContext {
  const { texts, isPair, nodes, dimensions } = rulesOf(output, item);
  return { texts, isPair, nodes, dimensions: dimensions.map(({ name }) => name), entities };
}
