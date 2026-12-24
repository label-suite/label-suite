/**
 * What an output type's settings ask of an answer. Which field holds the
 * labels, the most of them or the switch for overlaps is registered with the
 * output type (`answerRules`, Hard Rule 5): the platform judges by that field,
 * and by no other of the same kind. How a setting is read is shared with New
 * Task (`answer-controls/answer-settings`).
 */
import {
  allowsOverlap,
  dimensionSettings,
  labelSettings,
  numberSetting,
  relationTypeSettings,
  treeOptions,
  type AnswerField,
  type TreeOption,
} from "@/components/answer-controls/answer-settings";
import { usableRange } from "@/components/answer-controls/dimension-range";

import type { AnswerItem, OutputType } from "./answer-blocks";
import type { AnswerContext, PlacedSpan } from "./answer-values";
import type { OutputRules } from "./read-prefill";

/** The one field a rule names; none when it names none. */
function registered({ fields }: OutputType, key: string | null): readonly AnswerField[] {
  return fields.filter((field) => field.key === key);
}

/** The labels to choose from, or the types of a range, with their stored colours. */
export function labelsFor(output: OutputType): { name: string; color: string | null }[] {
  return labelSettings(registered(output, output.answerRules.labelSetting), output.settings);
}

/** The nodes of the label tree to choose from. */
export function nodesFor(output: OutputType): TreeOption[] {
  return treeOptions(registered(output, output.answerRules.labelSetting), output.settings);
}

/** The types a relation may have. */
export function relationTypesFor(output: OutputType): string[] {
  return relationTypeSettings(registered(output, output.answerRules.labelSetting), output.settings);
}

/** The most labels, or the most characters; 0 for no limit. */
export function limitFor(output: OutputType): number {
  const { lengthSetting, selectionSetting } = output.answerRules;
  return numberSetting(registered(output, selectionSetting ?? lengthSetting), output.settings);
}

/** Whether two ranges may share characters. */
export function mayOverlap(output: OutputType): boolean {
  return allowsOverlap(registered(output, output.answerRules.overlapSetting), output.settings);
}

/** Reads what a prefill and an answer of `output` have to fit. */
export function rulesOf(output: OutputType, item: AnswerItem): OutputRules {
  const { fields, settings } = output;
  return {
    texts: item.inputs.map(({ text }) => text),
    isPair: item.isPair,
    labels: labelsFor(output).map(({ name }) => name),
    nodes: nodesFor(output).map(({ id, idPath }) => ({ id, path: idPath })),
    limit: limitFor(output),
    // The platform refuses a task whose dimension has no range, so none is left out here.
    dimensions: dimensionSettings(fields, settings).flatMap(({ name, ...bounds }) => {
      const range = usableRange(bounds);
      return range === null || typeof name !== "string" ? [] : [{ name, ...range }];
    }),
    relationTypes: relationTypesFor(output),
    allowsOverlap: mayOverlap(output),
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
