import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { OwnReviewData, OwnReviewOutputData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { AnswerLine } from "./answer-text";
import { RulingResults, type RulingResultsProps } from "./arbitration/ruling-results";
import { AnswerRows, ResultRows } from "./result-rows";
import { DECISION_WORDS, takesReason } from "./review-decisions";
import type { KeptReview } from "./review-snapshot";

/** Props of {@link MadeDecision}. */
interface MadeDecisionProps {
  output: OutputType;
  item: AnswerItem;
  /** What he sent for the output type. */
  own: OwnReviewOutputData;
}

/** A value that is a word or two stands in the line; a text or a list of marks has its own. */
function isShort({ value, bypassed }: OwnReviewOutputData): boolean {
  return bypassed || value === null || "paths" in value || "scores" in value;
}

/** His decision on one output type, and only for 「修正」 the corrected value. */
function MadeDecision({ output, item, own }: MadeDecisionProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const named = t("review.result.named", { name: output.name });
  const words = `${named}${t(DECISION_WORDS[own.decision], { ns: "common" })}`;
  if (own.decision !== "modify") return words;
  if (!isShort(own)) {
    return (
      <>
        {words}
        <AnswerLine title={t("review.own.value")} {...{ output, item }} answer={own} />
      </>
    );
  }
  return (
    <div className="[&>div]:inline">
      <AnswerLine title={`${words}${t("review.own.opened")}`} {...{ output, item }} answer={own} />
      {t("review.own.closed")}
    </div>
  );
}

/** What became of each item once somebody has ruled, and that nothing can be changed any more. */
function AfterRuling({ isFrozen, ...results }: RulingResultsProps & { isFrozen: boolean }) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <>
      {isFrozen ? (
        <p
          data-testid="ws-review-frozen-by-vote"
          className="mt-3 text-(length:--text-meta) text-muted-foreground"
        >
          {t("review.own.frozen")}
        </p>
      ) : null}
      <div className="mt-(--space-xs)">
        <RulingResults {...results} />
      </div>
    </>
  );
}

/** Props of {@link SubmittedReviewCard}. */
export interface SubmittedReviewCardProps {
  /** The unit, with the annotator's answers. */
  review: KeptReview;
  /** The review he sent, as the platform keeps it; never a draft. */
  own: OwnReviewData;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** 「修改我的審核」 was pressed; absent for who cannot change it any more. */
  onChange?: () => void;
  /** It was his to change until somebody ruled on the unit, and that is said in the button's place. */
  isFrozen?: boolean;
  /** Its title, which gets the focus when the unit has become this one. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** 「修改我的審核」, which gets it back when he changes nothing after all. */
  changeRef?: Ref<HTMLButtonElement>;
}

/**
 * The review he sent of a unit that is in dispute (spec 04-02
 * §當事審核員重入爭議單位; annotation-review-submission ui-design §自己送出的審核):
 * the annotator's answers, his decisions and his reasons, as text; once somebody
 * has ruled on the unit, what became of each item under them.
 */
export function SubmittedReviewCard(props: SubmittedReviewCardProps) {
  const { review, own, outputTypes, onChange, isFrozen = false, titleRef, changeRef } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { item, unit } = review;
  const made = outputTypes.flatMap((output) => {
    const found = own.outputs.find(({ outputType }) => outputType === output.key);
    return found === undefined ? [] : [{ output, own: found }];
  });
  const reasoned = made.filter(({ own: { decision } }) => takesReason(decision));
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-review-submitted-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3
        ref={titleRef}
        id={id}
        tabIndex={-1}
        className="mb-(--space-xs) text-(length:--text-caption) font-semibold outline-none"
      >
        {t("review.own.title")}
      </h3>
      <p
        data-testid="ws-review-submitted-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("review.own.note")}
      </p>
      <AnswerRows
        testId="ws-review-submitted-original"
        label={t("review.result.original")}
        {...{ outputTypes, item }}
        answers={unit.answer.outputs}
      />
      <ResultRows testId="ws-review-submitted-decision" label={t("review.own.decision")}>
        {made.map((each) => (
          <div key={each.output.key} data-testid="ws-result-value" className="min-w-0">
            <MadeDecision item={item} {...each} />
          </div>
        ))}
      </ResultRows>
      {reasoned.length === 0 ? null : (
        <ResultRows testId="ws-review-submitted-reason" label={t("review.own.reason")}>
          {reasoned.map(({ output, own: { reason } }) => (
            <p
              key={output.key}
              data-testid="ws-result-value"
              className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-line"
            >
              {t("review.result.named", { name: output.name })}
              {reason === "" ? t("ruling.noReason", { ns: "common" }) : reason}
            </p>
          ))}
        </ResultRows>
      )}
      {onChange === undefined ? null : (
        <Button
          ref={changeRef}
          type="button"
          variant="neutral-outline"
          size="xs"
          data-testid="ws-review-edit-my-decision-btn"
          className="mt-3"
          onClick={onChange}
        >
          {t("review.own.change")}
        </Button>
      )}
      {unit.ruling === null ? null : (
        <AfterRuling {...{ isFrozen, outputTypes, item }} ruling={unit.ruling} />
      )}
    </Card>
  );
}
