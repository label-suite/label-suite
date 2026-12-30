import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { AnswerLine, type ShownAnswer } from "./answer-text";

/** Props of {@link ResultRows}. */
export interface ResultRowsProps {
  /** What the part is about. */
  label: string;
  /** Names the part for the tests and the comparison with the prototype. */
  testId?: string;
  /** Its title stands above what is in it, as strong as the text. */
  stacked?: boolean;
  /** What is in it, one below the other. */
  children: ReactNode;
}

/**
 * One part of a card that can only be read: its title at the left, 112px wide
 * at every width, and what is in it at the right (annotation-review-submission
 * ui-design §定稿卡). The card of a settled unit and that of his own review are
 * both made of these.
 */
export function ResultRows({ label, testId, stacked = false, children }: ResultRowsProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "text-(length:--text-label) leading-(--leading-body-zh)",
        stacked
          ? "min-w-0 pb-2.5"
          : "grid grid-cols-[112px_minmax(0,1fr)] gap-(--space-sm) pt-(--space-sm)",
      )}
    >
      <h4
        data-testid="ws-result-label"
        className={
          stacked
            ? "mb-(--space-xs) font-semibold text-foreground"
            : "font-bold text-muted-foreground"
        }
      >
        {label}
      </h4>
      <div className="flex min-w-0 flex-col gap-0.5 text-foreground">{children}</div>
    </div>
  );
}

/** Props of {@link AnswerRows}. */
export interface AnswerRowsProps extends Omit<ResultRowsProps, "children"> {
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The item. */
  item: AnswerItem;
  /** The answers. */
  answers: readonly (ShownAnswer & { outputType: string })[];
}

/** A part with a whole answer: every output type under its name. */
export function AnswerRows({ outputTypes, item, answers, ...part }: AnswerRowsProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <ResultRows {...part}>
      {outputTypes.map((output) => {
        const answer = answers.find(({ outputType }) => outputType === output.key);
        return answer === undefined ? null : (
          <div key={output.key} data-testid="ws-result-value" className="min-w-0">
            <AnswerLine
              title={t("review.result.named", { name: output.name })}
              {...{ output, item, answer }}
            />
          </div>
        );
      })}
    </ResultRows>
  );
}
