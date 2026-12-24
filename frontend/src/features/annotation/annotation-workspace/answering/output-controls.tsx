/**
 * The control of each interaction (annotation-answering design D6): the only
 * file of the workspace that names the interactions, and only as the keys of
 * this table. A new output type with one of them needs no change here; a new
 * interaction is a type error until it has a row.
 */
import type { ComponentType } from "react";

import type { AnnotationWorkspaceOutputTypeDataPreview } from "@/api/generated/label-suite.schemas";

import { waitsForControl, type AnswerItem, type OutputType } from "./answer-blocks";
import type { AnswerKind } from "./answer-values";
import {
  ChoiceAnswer,
  EntityAnswer,
  RelationAnswer,
  ScoreAnswer,
  SequenceAnswer,
  TextAnswer,
  TreeAnswer,
  type AnswerControlProps,
} from "./control-adapters";

/** How one interaction is answered. */
interface OutputControl {
  /** The kind of value it holds. */
  kind: AnswerKind;
  /** The control. */
  Control: ComponentType<AnswerControlProps>;
  /** It is answered by marking the text, which not every item allows. */
  marksText?: boolean;
  /** It shows the question so that a free text beside it does not repeat it (as New Task does). */
  showsQuestion?: boolean;
  /** 「無法判定」 disables only its own answer part, so its question stays readable. */
  disablesItself?: boolean;
}

/** The control of each interaction. */
export const OUTPUT_CONTROLS = {
  span_tagging: { kind: "spans", Control: SequenceAnswer, marksText: true },
  entity_spans: { kind: "spans", Control: EntityAnswer, marksText: true, showsQuestion: true },
  relation_triples: { kind: "triples", Control: RelationAnswer, marksText: true },
  single_choice: { kind: "choice", Control: ChoiceAnswer },
  tree_choice: { kind: "tree", Control: TreeAnswer },
  slider: { kind: "scores", Control: ScoreAnswer },
  slider_list: { kind: "scores", Control: ScoreAnswer },
  free_text: { kind: "text", Control: TextAnswer, disablesItself: true },
} satisfies Record<AnnotationWorkspaceOutputTypeDataPreview, OutputControl>;

/** The control of an output type. */
export function controlOf({ preview }: OutputType): OutputControl {
  return OUTPUT_CONTROLS[preview];
}

/** Whether the output type can be answered for this item. */
export function isOpen(output: OutputType, item: AnswerItem): boolean {
  return !waitsForControl(item) || controlOf(output).marksText !== true;
}

/** Whether anything can be answered for this item; false leaves only the question to read. */
export function canAnswer(outputs: readonly OutputType[], item: AnswerItem): boolean {
  return outputs.some((output) => isOpen(output, item));
}

/** Which parts of the question stand on its own card: the ones no control shows itself. */
export function questionParts(
  outputs: readonly OutputType[],
  item: AnswerItem,
): { showsInput: boolean; showsEvidence: boolean } {
  const open = outputs.filter((output) => isOpen(output, item));
  return {
    showsInput: !open.some(({ rendersInput }) => rendersInput),
    showsEvidence: !open.some(({ rendersEvidence }) => rendersEvidence),
  };
}

/** Whether some control already shows the question, so a free text leaves it out. */
export function isQuestionShown(outputs: readonly OutputType[], item: AnswerItem): boolean {
  return outputs.some((output) => isOpen(output, item) && controlOf(output).showsQuestion === true);
}
