/**
 * What the middle column is made of (annotation-answering ui-design
 * §中欄由上而下, §標記卡): the item's texts, and one block for each output type.
 * Everything comes from what the task's settings declare; no output type is
 * known here by its name (Hard Rule 5).
 */
import type {
  AnnotationWorkspaceOutputTypeData,
  ItemFieldData,
  ItemTurnData,
} from "@/api/generated/label-suite.schemas";
import type { SourceItem, SourceTurn } from "@/components/answer-controls/source-text";

import { inputFields, missingInputs, segmentNames } from "../item-pair";
import type { PlacedTexts, Places } from "./dialogue-values";

/** One output type with its settings. */
export type OutputType = AnnotationWorkspaceOutputTypeData;

/** The item as the controls look at it. */
export interface AnswerItem extends PlacedTexts {
  /**
   * The texts to mark, in order: of the inputs, or of every turn of a dialogue.
   * The controls call one by its index.
   */
  texts: readonly string[];
  /** Its input fields, in order. */
  inputs: readonly ItemFieldData[];
  /** The turns when it is a dialogue; null for anything else, and empty when none has a text. */
  turns: readonly ItemTurnData[] | null;
  /** Its background fields. */
  evidence: readonly ItemFieldData[];
  /** The small titles of a pair's texts; empty when it is not a pair. */
  names: readonly string[];
  /**
   * What the page calls each text where it names one: a part of a pair by its
   * title, a turn by the number it shows. Empty when there is one text.
   */
  placeNames: readonly string[];
  /** The fields of a pair that have no content. */
  missing: readonly string[];
}

/** One output type's block, or the one block of an entity source and what takes its entities. */
export type AnswerBlock =
  { key: string; output: OutputType } | { key: string; entity: OutputType; relation: OutputType };

/** Reads the item's fields once for every block. */
export function answerItem(
  fields: readonly ItemFieldData[],
  itemNames: readonly string[],
): AnswerItem {
  const inputs = inputFields(fields);
  const turns = inputs.find((field) => field.format === "turns")?.turns ?? null;
  const names = segmentNames(inputs, itemNames);
  return {
    turns,
    texts: (turns ?? inputs).map(({ text }) => text),
    places: turns === null ? placesOf(inputs, itemNames) : "utterance",
    inputs,
    evidence: fields.filter(({ role }) => role === "evidence"),
    names,
    placeNames: turns?.map(({ number }) => `#${number}`) ?? names,
    missing: missingInputs(inputs, itemNames),
  };
}

/** How a place names one of the inputs; not at all where one is a list nobody can read. */
function placesOf(inputs: readonly ItemFieldData[], itemNames: readonly string[]): Places {
  if (inputs.some(({ format }) => format === "raw_turns")) return "none";
  return itemNames.length > 0 ? "segment" : "text";
}

/**
 * Whether anything in the item can be marked: not in a list of objects nobody
 * can read, nor in a dialogue without any text (04-02 Q103, Q110).
 */
export function isMarkable({ places, texts }: Pick<AnswerItem, "places" | "texts">): boolean {
  return places !== "none" && texts.length > 0;
}

/**
 * The texts to mark; of a pair without one side, the place where they would be.
 *
 * @param item The item.
 * @param turnOf Who says a turn and what number it has, with the page's words.
 */
export function sourcesOf(
  { texts, places, names, missing, turns }: AnswerItem,
  turnOf?: (turn: ItemTurnData) => SourceTurn,
): SourceItem[] {
  if (missing.length > 0) return [{ segment: null, name: null, source: { kind: "omitted" } }];
  if (places === "none") return [];
  return texts.map((text, index) => {
    const turn = turns?.[index];
    return {
      segment: places === "text" ? null : index,
      name: names[index] ?? null,
      source: { kind: "text", text },
      ...(turn === undefined || turnOf === undefined ? {} : { turn: turnOf(turn) }),
    };
  });
}

/** The blocks in the settings' order; two in one stand where the first of them does. */
export function blocksOf(outputs: readonly OutputType[]): AnswerBlock[] {
  const relation = outputs.find(({ entitySource }) =>
    outputs.some(({ key }) => key === entitySource),
  );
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
