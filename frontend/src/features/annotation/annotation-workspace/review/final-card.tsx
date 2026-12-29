import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewFinalCardData } from "@/api/generated/label-suite.schemas";
import { Card } from "@/components/ui/card";

import type { OutputType } from "../answering/answer-blocks";
import { ConflictChain } from "./conflict-chain";
import { RemainingUnits } from "./remaining-units";
import { AnswerRows, ResultRows } from "./result-rows";
import type { KeptReview } from "./review-snapshot";

/** Props of {@link FinalCard}. */
export interface FinalCardProps {
  /** The settled unit. */
  review: KeptReview;
  /** What the platform says of it besides the answer. */
  card: ReviewFinalCardData;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** Its title, which gets the focus when his review settled the unit. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * A settled unit (spec 04-02 §定稿結果卡; annotation-review-submission ui-design
 * §定稿卡): what is left for him to review, and the result as text. What the
 * annotator had answered, and what became of it, stand there only when
 * something was in dispute. On the two roads this version knows the result is
 * the annotator's answer; of a unit settled in another way no result is told.
 */
export function FinalCard({ review, card, outputTypes, titleRef }: FinalCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { item, unit } = review;
  const { conflicts, remaining } = card;
  const isAnnotators = unit.route === "direct" || unit.route === "revised";
  const answer = { outputTypes, item, answers: unit.answer.outputs };
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-review-finalized-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3
        ref={titleRef}
        id={id}
        tabIndex={-1}
        className="mb-(--space-xs) text-(length:--text-caption) font-semibold outline-none"
      >
        {t("review.final.title")}
      </h3>
      <p
        data-testid="ws-review-finalized-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("review.final.note")}
      </p>
      <RemainingUnits remaining={remaining} />
      {conflicts.length === 0 ? null : (
        <AnswerRows
          testId="ws-finalized-original"
          label={t("review.result.original")}
          {...answer}
        />
      )}
      {isAnnotators ? (
        <AnswerRows testId="ws-finalized-result" label={t("review.result.final")} {...answer} />
      ) : null}
      {conflicts.length === 0 ? null : (
        <ResultRows testId="ws-finalized-trace" label={t("review.result.conflicts")}>
          {conflicts.map((conflict, index) => {
            const output = outputTypes.find(({ key }) => key === conflict.outputType);
            return output === undefined ? null : (
              <ConflictChain
                key={`${conflict.outputType}${String(index)}`}
                {...{ conflict, output, item }}
              />
            );
          })}
        </ResultRows>
      )}
    </Card>
  );
}
