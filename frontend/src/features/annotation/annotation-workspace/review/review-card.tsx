import { useMemo, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import { Card } from "@/components/ui/card";

import type { AnswerBlock, AnswerItem, OutputType } from "../answering/answer-blocks";
import type { AnswerSpan } from "../answering/answer-values";
import { OutputBlock, UnifiedBlock } from "../answering/output-block";
import type { ItemAnswer } from "../answering/use-item-answer";
import { AnswerText } from "./answer-text";
import { DecisionRow } from "./decision-row";
import { NO_DECISION, type Decision, type Decisions } from "./review-decisions";

/** What every card of a unit needs. */
export interface ReviewCardContext {
  /** The item. */
  item: AnswerItem;
  /** What the annotator submitted. */
  reviewed: readonly ReviewedOutputData[];
  /** The correction, whole. */
  answer: ItemAnswer;
  /** The entities the platform gives for a correction; only relations alone look at them. */
  entities: readonly AnswerSpan[];
  /** What is decided. */
  decisions: Decisions;
  /** The unit is of a dry run. */
  isDryRun: boolean;
  /** It can only be read: the review is on its way. */
  readOnly: boolean;
  /** One of an output type's three buttons was pressed. */
  onDecide: (key: string, pressed: Decision) => void;
  /** An output type's reason was written. */
  onReason: (key: string, reason: string) => void;
  /** He left the field of a reason. */
  onReasonDone: () => void;
  /** Takes a sentence for the status line. */
  announce: (sentence: string) => void;
}

/** Props of {@link ReviewCard}. */
export interface ReviewCardProps extends ReviewCardContext {
  /** One output type, or an entity source with what takes its entities. */
  block: AnswerBlock;
  /** Another card shows the question already. */
  questionShown: boolean;
  /** Whether it is read out here that a side of a pair has no content. */
  announced: boolean;
  /** The card, for who looks for its first title. */
  ref?: Ref<HTMLDivElement>;
}

/** The output types a card is about. */
function outputsOf(block: AnswerBlock): OutputType[] {
  return "relation" in block ? [block.entity, block.relation] : [block.output];
}

/** The annotator's own controls, starting with his answer. */
function Correction(props: ReviewCardProps) {
  const { block, item, answer, entities, announce, announced, questionShown, readOnly } = props;
  // The card has no title of the output type; its name is for who cannot see it.
  const output = useMemo(
    () => ("relation" in block ? null : { ...block.output, showsPreviewTitle: false }),
    [block],
  );
  const common = { item, answer, announce, announced, readOnly, asksReason: false };
  if ("relation" in block) {
    return <UnifiedBlock entity={block.entity} relation={block.relation} {...common} />;
  }
  if (output === null) return null;
  return (
    <OutputBlock
      output={output}
      questionShown={questionShown}
      entities={entities}
      isNamedOutside
      {...common}
    />
  );
}

/**
 * One card of a unit that can be reviewed (spec 04-02 §審核卡;
 * annotation-review-unit ui-design §審核卡): the original answer, the
 * correction, a dashed line, and the decision with its reason. It is the same
 * in a dry run and in the official one.
 */
export function ReviewCard(props: ReviewCardProps) {
  const { block, item, reviewed, decisions, isDryRun, readOnly } = props;
  const { onDecide, onReason, onReasonDone } = props;
  const { t } = useTranslation("annotationWorkspace");
  const outputs = outputsOf(block);
  const isNamed = outputs.length > 1;
  const name =
    "relation" in block
      ? t("review.merged", { entity: block.entity.name, relation: block.relation.name })
      : block.output.name;
  return (
    <Card
      ref={props.ref}
      role="region"
      aria-label={name}
      data-testid="ws-review-card"
      className="min-w-0 gap-3 p-(--space-lg)"
    >
      <div className="flex min-w-0 flex-col gap-(--space-sm)">
        {outputs.map((output) => {
          const answer = reviewed.find(({ outputType }) => outputType === output.key);
          return answer === undefined ? null : (
            <AnswerText
              key={output.key}
              output={output}
              item={item}
              answer={answer}
              isNamed={isNamed}
            />
          );
        })}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3
          data-testid="ws-correction-title"
          className="text-(length:--text-label) font-bold text-muted-foreground"
        >
          {t("review.correction")}
        </h3>
        <div
          data-testid="ws-correction"
          data-review-part="correction"
          data-outputs={outputs.map(({ key }) => key).join(" ")}
          className="min-w-0"
        >
          <Correction {...props} />
        </div>
      </div>
      <div
        data-testid="ws-decision-row"
        className="flex min-w-0 flex-col gap-(--space-sm) border-t border-dashed border-border pt-2.5"
      >
        {outputs.map(({ key, name: ownName }) => (
          <DecisionRow
            key={key}
            name={ownName}
            isNamed={isNamed}
            isDryRun={isDryRun}
            outputKey={key}
            readOnly={readOnly}
            made={decisions[key] ?? NO_DECISION}
            onDecide={(pressed) => {
              onDecide(key, pressed);
            }}
            onReason={(reason) => {
              onReason(key, reason);
            }}
            onReasonDone={onReasonDone}
          />
        ))}
      </div>
    </Card>
  );
}
