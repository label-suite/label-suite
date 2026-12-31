import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type {
  ReviewConflictData,
  ReviewConflictStepData,
} from "@/api/generated/label-suite.schemas";
import { entriesOf } from "@/lib/answer-entries";
import { formatLocalDateTime } from "@/lib/date";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import type { ShownAnswer } from "./answer-text";
import { ItemName } from "./arbitration/side-words";
import { PressTooltip } from "./press-tooltip";
import { DECISION_WORDS } from "./review-decisions";
import { annotatorName } from "./unit-name";

/** The letters of the two sides, as the choices of a ruling have them. */
const SIDES = { annotator: "A", reviewer: "B" } as const;

/** What one of them did: 「標記 A」, 「審核 B（修正）」, 「仲裁 B」 or 「負責人裁定 B」. */
function useStepWords(): (step: ReviewConflictStepData) => string {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  return ({ role, decision, isRuling }) => {
    const isLeader = role === "project_leader";
    switch (decision) {
      case null:
        return t("review.chain.annotator");
      case "accept":
      case "modify":
      case "bypass":
        return t("review.chain.reviewer", {
          decision: t(DECISION_WORDS[decision], { ns: "common" }),
        });
      case "neither":
        return isLeader
          ? t("review.chain.leaderNeither")
          : t("review.chain.arbiter", { choice: t("ruling.neither", { ns: "common" }) });
      case "custom":
      case "excluded":
        return t("review.chain.exception", { action: t(`review.chain.action.${decision}`) });
      default:
        // A project leader may have ruled on the item, or settled what was left of it.
        if (!isRuling)
          return t("review.chain.exception", { action: t(`review.chain.action.${decision}`) });
        return t(isLeader ? "review.chain.leader" : "review.chain.arbiter", {
          choice: SIDES[decision],
        });
    }
  };
}

/**
 * The step whose side does not have the item (spec 04-02 §定稿結果卡 第 4 條);
 * -1 when none does, or when it is not certain. The platform does not say it for
 * each step: that the annotator has it is seen in his answer, and then it was a
 * reviewer who took it away. It was the last review when that one was ruled on,
 * and the first of two when the second one agreed.
 */
function stepWithout(
  { item, steps }: ReviewConflictData,
  answer: ShownAnswer | undefined,
  output: OutputType,
): number {
  if (item === null || answer?.value == null) return -1;
  // One value takes the place of another, and a score of a dimension is another score.
  const isOneValue = "text" in item || "scores" in item || output.answerRules.maxPaths === 1;
  const [key] = entriesOf(item).keys();
  if (isOneValue || key === undefined) return -1;
  if (!entriesOf(answer.value).has(key)) return 0;
  const reviews = steps.flatMap(({ role }, index) => (role === "reviewer" ? index : []));
  const isRuled = steps.some(({ isRuling }) => isRuling);
  const found = isRuled ? reviews.at(-1) : reviews.length === 2 ? reviews[0] : undefined;
  return found === undefined || steps[found]?.decision === "bypass" ? -1 : found;
}

/** Who did what and when, one on each line; no account name, and nothing of the reasons. */
function StepDetails({ steps }: Pick<ReviewConflictData, "steps">) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  return steps.map(({ role, name, deletedCode, at }) => (
    <span key={`${role}${at}`} className="block">
      {[
        role === "arbiter"
          ? t("review.chain.arbiterRole")
          : t(`taskRole.${role}`, { ns: "common" }),
        annotatorName({ name, code: deletedCode }, t),
        formatLocalDateTime(at),
      ].join(" · ")}
    </span>
  ));
}

/** Props of {@link ConflictChain}. */
export interface ConflictChainProps {
  /** The item that was in dispute, and what was done to it. */
  conflict: ReviewConflictData;
  /** What the annotator submitted for its output type. */
  answer: ShownAnswer | undefined;
  /** Its output type with its name in the language of now. */
  output: OutputType;
  /** The item of the data. */
  item: AnswerItem;
}

/**
 * What became of one item that was in dispute, on one line (spec 04-02
 * §定稿結果卡 第 4–6 條). Under the pointer, with the focus or with a press it
 * tells who it was and when. When the platform does not say which item it was,
 * only the output type is named.
 */
export function ConflictChain({ conflict, answer, output, item }: ConflictChainProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const wordsOf = useStepWords();
  const { item: entry, steps } = conflict;
  const without = stepWithout(conflict, answer, output);
  return (
    <PressTooltip told={<StepDetails steps={steps} />}>
      <div
        role="group"
        tabIndex={0}
        data-testid="ws-finalized-trace-row"
        className="min-w-0 rounded-(--radius-sm) outline-none [overflow-wrap:anywhere] focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <ItemName {...{ output, item, entry }} />
        {t("review.chain.colon")}
        {steps.map((step, index) => (
          <Fragment key={`${step.role}${step.at}`}>
            {index === 0 ? null : (
              <>
                <span aria-hidden="true">{" ➔ "}</span>
                <span className="sr-only">{t("review.chain.then")}</span>
              </>
            )}
            {wordsOf(step)}
            {index === without
              ? `${t("review.chain.colon")}${t("ruling.absent", { ns: "common" })}`
              : null}
          </Fragment>
        ))}
      </div>
    </PressTooltip>
  );
}
