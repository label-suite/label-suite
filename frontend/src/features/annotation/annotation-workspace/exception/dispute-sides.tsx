import { useTranslation } from "react-i18next";

import type {
  DisputeSideData,
  ExceptionItemContentData,
} from "@/api/generated/label-suite.schemas";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { SideWords } from "../review/arbitration/side-words";
import { personName } from "./exception-rules";

/** Props of {@link DisputeSides}. */
export interface DisputeSidesProps {
  /** What the platform gives of the exception. */
  content: ExceptionItemContentData;
  /** The item he settles. */
  disputed: ExceptionItemContentData["items"][number];
  /** Its output type with its name in the language of now. */
  output: OutputType;
  /** The item of the data. */
  item: AnswerItem;
}

const LINE = "text-(length:--text-label) [overflow-wrap:anywhere]";

/**
 * What he decides by (spec 04-02 §例外處置畫面的外殼 第 1、7、9 條): who the two
 * were, what each has, why the reviewer decided so, and who took neither side and
 * why: an arbiter by his name, a project leader by what made it his to rule on.
 */
export function DisputeSides({ content, disputed, output, item }: DisputeSidesProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const { annotator, reviewer, ruler, rulingReason } = content;
  const { reviewerDecision, reviewerReason } = disputed;
  const reasonOr = (reason: string) =>
    reason.trim() === "" ? t("ruling.noReason", { ns: "common" }) : reason;
  const side = (whose: "annotator" | "reviewer", given: DisputeSideData) => (
    <p
      data-testid="ws-exception-pool-side"
      className={`${LINE} mb-(--space-xs) whitespace-pre-line`}
    >
      {t(`ruling.${whose}`, { ns: "common" })}
      <SideWords
        {...{ output, item }}
        side={given}
        decision={whose === "reviewer" ? reviewerDecision : undefined}
      />
    </p>
  );
  return (
    <>
      <p
        data-testid="ws-exception-pool-people"
        className={`${LINE} mb-(--space-sm) text-muted-foreground`}
      >
        {t("exception.people", {
          annotator: personName(annotator, t),
          reviewer: personName(reviewer, t),
        })}
      </p>
      {side("annotator", disputed.annotator)}
      {side("reviewer", disputed.reviewer)}
      {reviewerReason === null ? null : (
        <p
          data-testid="ws-exception-pool-reviewer-reason"
          className={`${LINE} mb-(--space-xs) whitespace-pre-line text-muted-foreground`}
        >
          {t("ruling.reviewerReason", { ns: "common", reason: reasonOr(reviewerReason) })}
        </p>
      )}
      <p
        data-testid="ws-exception-pool-origin"
        className={`${LINE} mb-(--space-sm) whitespace-pre-line text-muted-foreground`}
      >
        {t("exception.ruler", {
          source:
            ruler.ruledAs === "arbiter"
              ? t("exception.arbiter", { name: personName(ruler, t) })
              : t(`leader.source.${ruler.ruledAs}`),
          reason: reasonOr(rulingReason),
        })}
      </p>
    </>
  );
}
