import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { RulingData } from "@/api/generated/label-suite.schemas";
import { Card } from "@/components/ui/card";

import type { OutputType } from "../../answering/answer-blocks";
import { countText } from "../../numbers";
import { AnswerRows } from "../result-rows";
import type { KeptReview } from "../review-snapshot";
import { RulingResults } from "./ruling-results";

/** Props of {@link RuledCard}. */
export interface RuledCardProps {
  /** The unit, with the annotator's answers. */
  review: KeptReview;
  /** What became of it. */
  ruling: RulingData;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** Its title, which gets the focus when the unit has become this one. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * The arbitration card once somebody has ruled and something is left to the
 * project leader (spec 04-02 §仲裁版面 第 21 條): the same card, only to be read.
 */
export function RuledCard({ review, ruling, outputTypes, titleRef }: RuledCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { item, unit } = review;
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-arbitration-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3
        ref={titleRef}
        id={id}
        tabIndex={-1}
        className="mb-(--space-xs) text-(length:--text-caption) font-semibold outline-none"
      >
        {t("review.arbitration.title")}
      </h3>
      <p
        data-testid="ws-arbitration-ruled-note"
        className="mb-2.5 rounded-(--radius-md) border border-info-border bg-info-bg px-3 py-(--space-sm) text-(length:--text-meta) text-foreground"
      >
        {t("review.arbitration.ruled", { n: countText(ruling.pendingCount) })}
      </p>
      <AnswerRows
        stacked
        testId="ws-arbitration-agreed"
        label={t("review.arbitration.agreed")}
        {...{ outputTypes, item }}
        answers={unit.answer.outputs}
      />
      <RulingResults {...{ ruling, outputTypes, item }} />
    </Card>
  );
}
