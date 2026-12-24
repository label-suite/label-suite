/**
 * What the middle column is made of (annotation-answering ui-design
 * §中欄由上而下, §標記卡): the item's texts, and one block for each output type.
 * Everything comes from what the task's settings declare; no output type is
 * known here by its name (Hard Rule 5).
 */
import type {
  AnnotationWorkspaceOutputTypeData,
  ItemFieldData,
} from "@/api/generated/label-suite.schemas";
import type { SourceItem } from "@/components/answer-controls/source-text";

import { inputFields, missingInputs, segmentNames } from "../item-pair";

/** One output type with its settings. */
export type OutputType = AnnotationWorkspaceOutputTypeData;

/** The item as the controls look at it. */
export interface AnswerItem {
  /** Its texts, in order; a segment is the index. */
  inputs: readonly ItemFieldData[];
  /** Its background fields. */
  evidence: readonly ItemFieldData[];
  /** Whether it is a pair. */
  isPair: boolean;
  /** The small titles of a pair's texts; empty when it is not a pair. */
  names: readonly string[];
  /** The fields of a pair that have no content. */
  missing: readonly string[];
  /** Its input is a conversation, in which nothing can be marked yet (#1318). */
  isTalk: boolean;
}

/** One output type's block, or the one block of an entity source and what takes its entities. */
export type AnswerBlock =
  { key: string; output: OutputType } | { key: string; entity: OutputType; relation: OutputType };

/** Whether a field holds a list with an object in it, as a conversation does. */
function holdsTurns({ format, text }: ItemFieldData): boolean {
  if (format !== "json") return false;
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.some((each) => typeof each === "object" && each !== null);
  } catch {
    return false;
  }
}

/** Reads the item's fields once for every block. */
export function answerItem(
  fields: readonly ItemFieldData[],
  itemNames: readonly string[],
): AnswerItem {
  const inputs = inputFields(fields);
  return {
    inputs,
    evidence: fields.filter(({ role }) => role === "evidence"),
    isPair: itemNames.length > 0,
    names: segmentNames(inputs, itemNames),
    missing: missingInputs(inputs, itemNames),
    isTalk: inputs.some(holdsTurns),
  };
}

/** The texts to mark; of a pair without one side, the place where they would be. */
export function sourcesOf({ inputs, isPair, names, missing }: AnswerItem): SourceItem[] {
  if (missing.length > 0) return [{ segment: null, name: null, source: { kind: "omitted" } }];
  return inputs.map(({ text }, index) => ({
    segment: isPair ? index : null,
    name: names[index] ?? null,
    source: { kind: "text", text },
  }));
}

/** The blocks in the settings' order; two in one stand where the first of them does. */
export function blocksOf(outputs: readonly OutputType[], { isTalk }: AnswerItem): AnswerBlock[] {
  const relation = isTalk
    ? undefined
    : outputs.find(({ entitySource }) => outputs.some(({ key }) => key === entitySource));
  const entity = outputs.find(({ key }) => key === relation?.entitySource);
  if (relation === undefined || entity === undefined) {
    return outputs.map((output) => ({ key: output.key, output }));
  }
  const both = outputs.filter((output) => output === relation || output === entity);
  return outputs.flatMap((output): AnswerBlock[] => {
    if (output === both[0]) return [{ key: entity.key, entity, relation }];
    return output === both[1] ? [] : [{ key: output.key, output }];
  });
}
