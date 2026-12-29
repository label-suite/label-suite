import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type {
  ReviewConflictData,
  ReviewConflictStepData,
} from "@/api/generated/label-suite.schemas";
import { formatLocalDateTime } from "@/lib/date";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { AnswerEntry } from "./answer-text";
import { PressTooltip } from "./press-tooltip";
import { DECISION_WORDS } from "./review-decisions";
import { annotatorName } from "./unit-name";

/** What one of them did: 「標記 A」 or 「審核 B（修正）」. */
function StepWords({ step: { role, decision } }: { step: ReviewConflictStepData }) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  if (role === "annotator" || decision === null) return t("review.chain.annotator");
  // What an arbiter or the project leader decided is still to be put in words (#1350 7.6).
  if (!(decision in DECISION_WORDS)) return null;
  const word = DECISION_WORDS[decision as keyof typeof DECISION_WORDS];
  return t("review.chain.reviewer", { decision: t(word, { ns: "common" }) });
}

/** Who did what and when, one on each line; no account name, and nothing of the reasons. */
function StepDetails({ steps }: Pick<ReviewConflictData, "steps">) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  return steps.map(({ role, name, deletedCode, at }) => (
    <span key={`${role}${at}`} className="block">
      {[
        t(`taskRole.${role}`, { ns: "common" }),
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
export function ConflictChain({ conflict, output, item }: ConflictChainProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { item: entry, steps } = conflict;
  return (
    <PressTooltip told={<StepDetails steps={steps} />}>
      <div
        role="group"
        tabIndex={0}
        data-testid="ws-finalized-trace-row"
        className="min-w-0 rounded-(--radius-sm) outline-none [overflow-wrap:anywhere] focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {output.name}
        {entry === null ? null : (
          <>
            {" · "}
            <AnswerEntry output={output} item={item} value={entry} />
          </>
        )}
        {t("review.chain.colon")}
        {steps.map((step, index) => (
          <Fragment key={`${step.role}${step.at}`}>
            {index === 0 ? null : (
              <>
                <span aria-hidden="true">{" ➔ "}</span>
                <span className="sr-only">{t("review.chain.then")}</span>
              </>
            )}
            <StepWords step={step} />
          </Fragment>
        ))}
      </div>
    </PressTooltip>
  );
}
