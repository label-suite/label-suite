/** Draws the annotation card with the whole answer of an item behind it, as the page does. */
import { render } from "@testing-library/react";
import { useState } from "react";

import type {
  AnnotationWorkspacePrefillData,
  ItemFieldData,
} from "@/api/generated/label-suite.schemas";

import type { StoredOutput } from "../submission/stored-answer";
import { AnnotationCard } from "./annotation-card";
import { answerItem, type OutputType } from "./answer-blocks";
import { input } from "./answering-fixtures.test-helper";
import { prefilledAnswer, startsOf, storedAnswer } from "./output-starts";
import { useItemAnswer, type ItemAnswer, type OutputAnswer } from "./use-item-answer";

export const SENTENCE = "台積電董事長魏哲家今天出席論壇";

/** What {@link renderCard} may change. */
export interface CardOptions {
  /** The item's fields; one sentence by default. */
  fields?: readonly ItemFieldData[];
  /** The names of a pair. */
  itemNames?: readonly string[];
  /** What the item starts with. */
  prefills?: readonly AnnotationWorkspacePrefillData[];
  /** The answer that is stored; nothing by default. */
  stored?: readonly StoredOutput[];
}

/** Draws the card; `answer()` gives the whole answer as it is by now. */
export function renderCard(
  outputs: readonly OutputType[],
  { fields = [input("text", SENTENCE)], itemNames = [], prefills = [], stored }: CardOptions = {},
) {
  const held: { answer: ItemAnswer | null } = { answer: null };
  const said: string[] = [];
  function Harness() {
    const item = answerItem(fields, itemNames);
    const [outputsNow, setHeld] = useState<readonly OutputAnswer[]>(() =>
      stored === undefined
        ? prefilledAnswer(startsOf(outputs, item, prefills))
        : storedAnswer(outputs, item, prefills, stored),
    );
    const answer = useItemAnswer(outputsNow, setHeld);
    held.answer = answer;
    return (
      <AnnotationCard
        outputs={outputs}
        item={item}
        answer={answer}
        announce={(sentence) => said.push(sentence)}
      />
    );
  }
  const view = render(<Harness />);
  return {
    ...view,
    /** Every sentence for the status line so far. */
    said: () => said,
    answer: (key: string) => {
      const found = held.answer?.outputs.find((each) => each.key === key);
      if (found === undefined) throw new Error(`no output ${key}`);
      return found;
    },
  };
}
