/**
 * An answer a project leader writes himself: how it begins, and what it is as it
 * would be sent (spec 04-02 §最終例外池 第 11、12 條; final-exceptions E8). It
 * begins empty, and nothing of either side is ever brought into it.
 */
import type { AnswerMarkData } from "@/api/generated/label-suite.schemas";
import type { AnsweredOutput } from "@/lib/final-answer";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { fromStored, type AnswerSpan } from "../answering/answer-values";
import { prefilledAnswer, startsOf } from "../answering/output-starts";
import type { OutputAnswer } from "../answering/use-item-answer";
import { sentAnswer } from "../submission/sent-answer";
import { checkCustomAnswer, type CustomError } from "./custom-check";

/** An empty answer to an output type. */
export function blankAnswer(output: OutputType, item: AnswerItem): OutputAnswer | null {
  return prefilledAnswer(startsOf([output], item, []))[0] ?? null;
}

/** The entities the platform gives, as the controls take them; one without a type has an empty one. */
export function spansOf(
  marks: readonly AnswerMarkData[],
  { texts, places }: AnswerItem,
): readonly AnswerSpan[] {
  const spans = marks.map((mark) => ({ ...mark, label: mark.label ?? "" }));
  const context = { texts, places, nodes: [], dimensions: [], entities: [] };
  const value = fromStored("spans", { spans }, context);
  return value.kind === "spans" ? value.spans : [];
}

/** What {@link writtenAnswer} looks at. */
export interface Writing {
  /** What the controls hold. */
  custom: OutputAnswer;
  output: OutputType;
  item: AnswerItem;
  /** The entities he can choose from now; null for anything but relations. */
  connectable: readonly AnswerMarkData[] | null;
  /** Every one he was ever given since he began; null in the same cases. */
  offered: readonly AnswerMarkData[] | null;
}

/** His answer as it would be sent, and what is wrong with it. */
export interface Written {
  answer: AnsweredOutput;
  /** None when it can be sent. */
  errors: readonly CustomError[];
}

/** Puts what the controls hold in the form it is sent in, and checks it. */
export function writtenAnswer({ custom, output, item, connectable, offered }: Writing): Written {
  // The ends of a relation have the types of the entities, as an annotator's do.
  const typed = (connectable ?? []).filter(({ label }) => label !== undefined);
  const source: OutputAnswer[] =
    output.entitySource === null || typed.length === 0
      ? []
      : [
          {
            ...custom,
            key: output.entitySource,
            value: { kind: "spans", spans: spansOf(typed, item) },
            bypassed: false,
          },
        ];
  const [sent] = sentAnswer([custom, ...source], [output], item);
  const { value = null, bypassed = false } = sent ?? {};
  return {
    answer: { outputType: output.key, value, bypassed },
    errors: checkCustomAnswer({ value, bypassed }, output, item, offered),
  };
}
