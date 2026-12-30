import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import type { RulingChoice } from "@/lib/final-answer";

import { RulingReason } from "./ruling-reason";

/** Props of {@link RulingItem}. */
export interface RulingItemProps {
  /** Which item it is: its output type, and which one of it. */
  name: ReactNode;
  /** Its number in the ruling, from 0, by which the page finds it. */
  index: number;
  /** What the annotator has for it. */
  annotator: ReactNode;
  /** What the reviewer has for it. */
  reviewer: ReactNode;
  /** Why the reviewer decided so; empty when he did not say, null when he had nothing to explain. */
  reviewerReason: string | null;
  /** What is chosen; null while nothing is. */
  choice: RulingChoice | null;
  /** Why; empty without a reason. */
  reason: string;
  /** Why the choice does not fit together with another; null while nothing is said. */
  conflict: string | null;
  /** The id of what says who will read the reason. */
  audienceId?: string;
  /** It can only be read: the ruling is on its way. */
  readOnly?: boolean;
  /** One of the three was pressed. */
  onChoose: (choice: RulingChoice) => void;
  /** The reason was written, with at most 500 characters. */
  onReason: (reason: string) => void;
}

const CHOICES = [
  { choice: "annotator", testId: "ws-arbitration-choose-a" },
  { choice: "reviewer", testId: "ws-arbitration-choose-b" },
  { choice: "neither", testId: "ws-arbitration-choose-reject" },
] as const satisfies readonly { choice: RulingChoice; testId: string }[];

/**
 * One item in dispute (spec 04-02 §仲裁版面; annotation-arbitration ui-design
 * §仲裁版面): what the reviewer said about it, a reason, and the three choices as
 * one group. A long value wraps inside its button and never widens the card. It
 * is given data and words, for a ruling is also made where the task is managed.
 */
export function RulingItem(props: RulingItemProps) {
  const { name, index, reviewerReason, choice, conflict, readOnly = false } = props;
  const { t } = useTranslation("common");
  const id = useId();
  const nameId = `${id}-name`;
  const conflictId = conflict === null ? undefined : `${id}-conflict`;
  const values = { annotator: props.annotator, reviewer: props.reviewer, neither: null };
  return (
    <div
      data-testid="ws-arbitration-item"
      data-ruling-item={index}
      className="min-w-0 border-t border-border py-2.5"
    >
      <h4
        id={nameId}
        data-testid="ws-arbitration-item-name"
        className="mb-1.5 text-(length:--text-label) font-semibold [overflow-wrap:anywhere]"
      >
        {name}
      </h4>
      {reviewerReason === null ? null : (
        <p
          data-testid="ws-arbitration-reviewer-reason"
          className="mb-1.5 text-(length:--text-label) [overflow-wrap:anywhere] whitespace-pre-line text-muted-foreground"
        >
          {t("ruling.reviewerReason", {
            reason: reviewerReason === "" ? t("ruling.noReason") : reviewerReason,
          })}
        </p>
      )}
      <RulingReason
        nameId={nameId}
        value={props.reason}
        onChange={props.onReason}
        readOnly={readOnly}
        audienceId={props.audienceId}
      />
      <div
        role="group"
        aria-labelledby={nameId}
        aria-describedby={conflictId}
        className="flex min-w-0 flex-wrap gap-1.5"
      >
        {CHOICES.map(({ choice: each, testId }) => (
          <Button
            key={each}
            type="button"
            size="xs"
            variant={choice === each ? "success-soft" : "neutral-outline"}
            data-testid={testId}
            aria-pressed={choice === each}
            aria-describedby={conflictId}
            aria-disabled={readOnly}
            onClick={() => {
              props.onChoose(each);
            }}
            className="h-auto min-h-7.5 max-w-full min-w-0 shrink text-left whitespace-normal"
          >
            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-line">
              {t(`ruling.${each}`)}
              {values[each]}
            </span>
          </Button>
        ))}
      </div>
      {conflict === null ? null : (
        <p
          id={conflictId}
          role="alert"
          data-testid="ws-ruling-conflict"
          className="mt-1.5 text-(length:--text-label) leading-(--leading-body-zh) text-error"
        >
          {conflict}
        </p>
      )}
    </div>
  );
}
