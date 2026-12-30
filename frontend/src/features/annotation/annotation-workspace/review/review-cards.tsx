import { useCallback, useMemo, useRef, useState, type RefObject } from "react";

import { blocksOf, type OutputType } from "../answering/answer-blocks";
import { fromStored, type AnswerSpan } from "../answering/answer-values";
import { isQuestionShown, questionParts } from "../answering/output-controls";
import { useFirstTitle } from "../answering/use-first-title";
import { QuestionCard } from "../question-card";
import type { NotifyWorkspace } from "../workspace-notice";
import { ReviewCard } from "./review-card";
import { decided, explained } from "./review-decisions";
import type { KeptReview } from "./review-snapshot";
import { changeDecisions } from "./unsaved-reviews";
import { useCorrection, useIsSending, useReview } from "./use-review";

/** Props of {@link ReviewCards}. */
export interface ReviewCardsProps {
  /** The key of the open unit. */
  reviewKey: string;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** The unit is of a dry run. */
  isDryRun: boolean;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** He left the field of a reason. */
  onReasonDone: () => void;
  /** The question's title, for the page that places the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

/** The entities the platform gives, as the controls take them; one without a type has an empty one. */
function useEntities({ unit, item }: KeptReview): readonly AnswerSpan[] {
  const { entities } = unit;
  const { texts, places } = item;
  return useMemo(() => {
    const spans = entities.map((mark) => ({ ...mark, label: mark.label ?? "" }));
    const context = { texts, places, nodes: [], dimensions: [], entities: [] };
    const value = fromStored("spans", { spans }, context);
    return value.kind === "spans" ? value.spans : [];
  }, [entities, texts, places]);
}

/** {@link ReviewCards} once the unit is there. */
function Cards({ review, ...props }: ReviewCardsProps & { review: KeptReview }) {
  const { reviewKey: key, outputTypes, isDryRun, notify, onReasonDone } = props;
  const answer = useCorrection(key, review, notify);
  const isSending = useIsSending(key);
  const entities = useEntities(review);
  const [said, setSaid] = useState("");
  const announce = useCallback((sentence: string) => {
    // The same words again are read out only when the text changes.
    setSaid((now) => (now === sentence ? `${sentence} ` : sentence));
  }, []);
  const firstCard = useRef<HTMLDivElement>(null);
  useFirstTitle(firstCard, props.titleRef);
  const blocks = blocksOf(outputTypes);
  const showsInput = questionParts(outputTypes).showsInput;
  const first = showsInput
    ? undefined
    : blocks.find((block) => "relation" in block || block.output.rendersInput);
  return (
    <>
      {blocks.map((block, index) => (
        <ReviewCard
          key={block.key}
          ref={index === 0 ? firstCard : undefined}
          block={block}
          item={review.item}
          reviewed={review.unit.answer.outputs}
          answer={answer}
          entities={entities}
          decisions={review.decisions}
          isDryRun={isDryRun}
          readOnly={isSending}
          questionShown={isQuestionShown(outputTypes)}
          announced={block === first}
          announce={announce}
          onDecide={(output, pressed) => {
            changeDecisions(key, (now) => decided(now, output, pressed));
          }}
          onReason={(output, reason) => {
            changeDecisions(key, (now) => explained(now, output, reason));
          }}
          onReasonDone={onReasonDone}
        />
      ))}
      <p role="status" data-testid="ws-answer-status" className="sr-only">
        {said}
      </p>
    </>
  );
}

/**
 * The question, when no card shows it itself (spec 04-02 Q93), and one card
 * for each output type in the settings' order; an entity source and what takes
 * its entities share one. Everything of the unit is drawn from the one snapshot
 * that is kept of it.
 */
export function ReviewCards(props: ReviewCardsProps) {
  const { outputTypes, itemNames, titleRef } = props;
  const review = useReview(props.reviewKey);
  if (review === null) return null;
  return (
    <>
      <QuestionCard
        fields={review.unit.fields}
        itemNames={itemNames}
        {...questionParts(outputTypes)}
        titleRef={titleRef}
      />
      <Cards {...props} review={review} />
    </>
  );
}
