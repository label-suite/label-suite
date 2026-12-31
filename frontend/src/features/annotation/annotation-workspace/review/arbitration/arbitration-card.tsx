import { useCallback, useId } from "react";
import { useTranslation } from "react-i18next";

import { ReasonAudienceNote } from "@/components/ruling/reason-audience-note";
import { Card } from "@/components/ui/card";
import type { AnnotationRunType } from "@/lib/annotation-address";

import type { OutputType } from "../../answering/answer-blocks";
import { AnswerRows } from "../result-rows";
import type { KeptReview } from "../review-snapshot";
import { changeRulings } from "../unsaved-reviews";
import { useIsSending } from "../use-review";
import { DisputeItems, type ChangeRulings } from "./dispute-items";
import { finalAnswerOf } from "./disputes";

/** Props of {@link ArbitrationCard}. */
export interface ArbitrationCardProps {
  /** The key of the unit. */
  reviewKey: string;
  /** The unit, with what is in dispute and what he has chosen. */
  review: KeptReview;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The stage: only a dry run is shown to the annotator with the reasons. */
  runType: AnnotationRunType;
}

/**
 * A unit in dispute, for who can rule on it (spec 04-02 §仲裁版面): what the
 * annotator answered, to read, and for each item whose side is taken. Nothing is
 * annotated again, so there are no controls to answer with.
 */
export function ArbitrationCard(props: ArbitrationCardProps) {
  const { reviewKey: key, review, outputTypes, runType } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const isSending = useIsSending(key);
  const change = useCallback<ChangeRulings>(
    (by) => {
      changeRulings(key, by);
    },
    [key],
  );
  const { unit, item, rulings } = review;
  const audienceId = runType === "dry_run" ? `${id}-audience` : undefined;
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-arbitration-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3 id={id} className="mb-(--space-xs) text-(length:--text-caption) font-semibold">
        {t("review.arbitration.title")}
      </h3>
      <p
        data-testid="ws-arbitration-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("review.arbitration.note")}
      </p>
      {audienceId === undefined ? null : <ReasonAudienceNote id={audienceId} />}
      <AnswerRows
        stacked
        testId="ws-arbitration-agreed"
        label={t("review.arbitration.agreed")}
        {...{ outputTypes, item }}
        answers={unit.answer.outputs}
      />
      <DisputeItems
        items={unit.arbitration?.items ?? []}
        {...{ rulings, change, outputTypes, item, audienceId }}
        answer={finalAnswerOf(review)}
        readOnly={isSending}
      />
    </Card>
  );
}
