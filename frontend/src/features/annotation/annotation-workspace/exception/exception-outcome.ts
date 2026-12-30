/**
 * What a decision of now would leave, worked out before anything is sent (spec
 * 04-02 §例外處置畫面的外殼 第 3 條, §仲裁版面 第 22 條; final-exceptions D1, D3).
 * It is the platform's own rule (`lib/final-answer`) over what the platform gave
 * of the unit. Only shapes and settings are looked at, never the name of an
 * output type (Hard Rule 5).
 */
import type {
  DisputeSideData,
  ExceptionItemContentData,
} from "@/api/generated/label-suite.schemas";
import type { AnswerRelation, AnswerValue } from "@/lib/answer-entries";
import {
  finalAnswer,
  type AnsweredOutput,
  type FinalAnswer,
  type ItemChoice,
  type Misfit,
} from "@/lib/final-answer";

import type { OutputType } from "../answering/answer-blocks";
import { ruledTypeOf } from "../review/arbitration/disputes";

/** What he can do with an item, by the platform's names. */
export type ExceptionAction = "annotator" | "reviewer" | "custom" | "exclude";

/** What a decision of now would leave. */
export interface ExceptionOutcome {
  /** Why the side he takes does not fit; none for anything else. */
  misfits: readonly Misfit["code"][];
  /** The relations that leave with an entity, besides those of an answer he wrote himself. */
  leaving: readonly AnswerRelation[];
  /** Those of his own answer that leave, the very objects of it. */
  ownLeaving: ReadonlySet<AnswerRelation>;
  /** What becomes 「無法判定」 with its entities. */
  undecidableWith: FinalAnswer["undecidableWith"];
  /** What would be stored for the item, or for the whole output type; null when it is left out. */
  value: DisputeSideData | null;
  /** The output types whose final answer would have nothing in it. */
  emptied: readonly string[];
}

/** What an item became, as a choice. */
const CHOICES: Readonly<
  Record<ExceptionItemContentData["items"][number]["outcome"], ItemChoice | null>
> = {
  annotator: "annotator",
  reviewer: "reviewer",
  custom: "custom",
  excluded: "exclude",
  pending: null,
};

const NOTHING: ReadonlySet<AnswerRelation> = new Set();
const isEmpty = (value: AnswerValue) =>
  Object.values(value).every((held: string | readonly unknown[]) => held.length === 0);

/** The final answer his decision leads to, open while another item is. */
function finalOf(
  content: ExceptionItemContentData,
  outputTypes: readonly OutputType[],
  action: ExceptionAction,
  own: AnsweredOutput | null,
): FinalAnswer {
  const { items, openItem, answer, agreedRelations, settledCustom } = content;
  const type = items[openItem]?.outputType;
  const choices = items.map(({ outputType, outcome }, index) =>
    index === openItem || (own !== null && outputType === type) ? action : CHOICES[outcome],
  );
  const customs = settledCustom.filter(({ outputType }) => own === null || outputType !== type);
  const rules = outputTypes.map(ruledTypeOf);
  const custom = own === null ? customs : [...customs, own];
  return finalAnswer(answer, { items, agreedRelations }, choices, rules, custom);
}

/** The side without the relations that leave; when it becomes 「無法判定」 that is all of it. */
function storedOf(
  side: DisputeSideData,
  leaving: ReadonlySet<unknown>,
  isUndecidable: boolean,
): DisputeSideData {
  if (isUndecidable) return { kind: "undecidable", value: null, relationUses: [] };
  const { value } = side;
  if (value === null || !("triples" in value) || leaving.size === 0) return side;
  return { ...side, value: { triples: value.triples.filter((each) => !leaving.has(each)) } };
}

/**
 * What the decision leaves.
 *
 * @param content What the platform gave of the exception.
 * @param outputTypes The task's output types, in order.
 * @param action What he has chosen.
 * @param own The answer he wrote, once it is one; null with any other action.
 * @returns Null while there is nothing to say: he writes an answer and it is not one yet.
 */
export function outcomeOf(
  content: ExceptionItemContentData,
  outputTypes: readonly OutputType[],
  action: ExceptionAction,
  own: AnsweredOutput | null,
): ExceptionOutcome | null {
  const opened = content.items[content.openItem];
  if (opened === undefined || (action === "custom" && own === null)) return null;
  const { outputType } = opened;
  const final = finalOf(content, outputTypes, action, own);
  const relationsOf = (isOwn: boolean) =>
    final.leaving.flatMap((each) =>
      (own !== null && each.outputType === outputType) === isOwn ? each.relation.triples : [],
    );
  const ownLeaving = new Set(relationsOf(true));
  const gone = new Set(final.leaving.flatMap(({ relation }) => relation.triples));
  const isUndecidable = final.undecidableWith.some((each) => each.outputType === outputType);
  const side: DisputeSideData | null =
    own !== null
      ? { kind: own.bypassed ? "undecidable" : "value", value: own.value, relationUses: [] }
      : action === "annotator" || action === "reviewer"
        ? opened[action]
        : null;
  const value = side === null ? null : storedOf(side, gone, isUndecidable);
  return {
    misfits: final.misfits.flatMap(({ item, code }) => (item === content.openItem ? code : [])),
    leaving: relationsOf(false),
    ownLeaving: ownLeaving.size === 0 ? NOTHING : ownLeaving,
    undecidableWith: final.undecidableWith,
    value,
    emptied: emptiedBy(final, own === null ? null : outputType, value),
  };
}

/**
 * The output types that lose every relation. While something else is open it is
 * only known of an answer he wrote, for that is the whole of its output type.
 */
function emptiedBy(
  { leaving, outputs }: FinalAnswer,
  ownType: string | null,
  value: DisputeSideData | null,
): string[] {
  const types = [...new Set(leaving.map(({ outputType }) => outputType))];
  return types.filter((type) => {
    if (type === ownType) return value?.value != null && isEmpty(value.value);
    const output = outputs?.find((each) => each.outputType === type);
    return output?.value != null && isEmpty(output.value);
  });
}
