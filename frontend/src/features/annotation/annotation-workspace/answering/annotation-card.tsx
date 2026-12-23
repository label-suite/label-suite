import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { PrefillErrorList } from "@/components/answer-controls/prefill-error-list";
import { Card } from "@/components/ui/card";

import { countText } from "../numbers";
import { blocksOf, type AnswerBlock, type AnswerItem, type OutputType } from "./answer-blocks";
import { OutputBlock, UnifiedBlock } from "./output-block";
import { canAnswer, isQuestionShown, questionParts } from "./output-controls";
import type { ItemAnswer } from "./use-item-answer";
import type { OutputFault } from "../submission/answer-faults";

/** Props of {@link AnnotationCard}. */
export interface AnnotationCardProps {
  /** The task's output types, in the settings' order. */
  outputs: readonly OutputType[];
  /** The item. */
  item: AnswerItem;
  /** The whole answer. */
  answer: ItemAnswer;
  /** Takes a sentence for the status line. */
  announce: (sentence: string) => void;
  /** What is marked as wrong with each output type. */
  faults?: ReadonlyMap<string, OutputFault>;
  /** Only to be looked at. */
  readOnly?: boolean;
  /** The card, for who looks for its first title. */
  ref?: Ref<HTMLDivElement>;
}

function showsInput(block: AnswerBlock): boolean {
  return "relation" in block || block.output.rendersInput;
}

/**
 * The card with the answers (annotation-answering ui-design §標記卡): a block
 * for each output type, one below the other with room and no line between
 * them. There is no card when nothing can be answered for this item.
 */
export function AnnotationCard(props: AnnotationCardProps) {
  const { outputs, item, answer, announce, faults, readOnly, ref } = props;
  const { t } = useTranslation("annotationWorkspace");
  if (!canAnswer(outputs, item)) return null;
  const blocks = blocksOf(outputs, item);
  const questionShown = isQuestionShown(outputs, item);
  // The question card says it first when it shows the texts; else the first block that does.
  const first = questionParts(outputs, item).showsInput ? undefined : blocks.find(showsInput);
  const mismatched = answer.outputs.reduce(
    (sum, { prefilled, start }) => (prefilled ? sum + start.mismatched : sum),
    0,
  );
  return (
    <Card ref={ref} data-testid="ws-annotation-card" className="min-w-0 p-(--space-lg)">
      <PrefillErrorList
        sentences={mismatched === 0 ? [] : [t("prefill.mismatched", { n: countText(mismatched) })]}
      />
      {blocks.map((block) => {
        const common = { item, answer, announce, announced: block === first, faults, readOnly };
        return "relation" in block ? (
          <UnifiedBlock
            key={block.key}
            entity={block.entity}
            relation={block.relation}
            {...common}
          />
        ) : (
          <OutputBlock
            key={block.key}
            output={block.output}
            questionShown={questionShown}
            {...common}
          />
        );
      })}
    </Card>
  );
}
