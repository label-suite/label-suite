import { Check, Minus, Pencil, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { textLength } from "@/components/answer-controls/text-positions";
import { useLimitedText } from "@/components/answer-controls/use-limited-text";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { countText } from "../numbers";
import {
  DECISIONS,
  DECISION_WORDS,
  takesReason,
  type Decision,
  type OutputDecision,
} from "./review-decisions";

/** The most characters of a reason (spec 04-02 Q89); the platform takes no more either. */
export const REASON_MAX_LENGTH = 500;

/** Props of {@link DecisionRow}. */
export interface DecisionRowProps {
  /** The output type's name. */
  name: string;
  /** Its name stands above the buttons, for there is another row like this one. */
  isNamed: boolean;
  /** The annotator will see the reason once the round is over, which is said under the field. */
  isDryRun: boolean;
  /** The output type's key, by which the page finds its decisions. */
  outputKey: string;
  /** It can only be read: the review is on its way. */
  readOnly?: boolean;
  /** What is decided. */
  made: OutputDecision;
  /** One of the three was pressed. */
  onDecide: (pressed: Decision) => void;
  /** The reason was written, with at most 500 characters. */
  onReason: (reason: string) => void;
  /** He left the field. */
  onReasonDone: () => void;
}

const LOOKS = {
  accept: { icon: Check, chosen: "success-soft", testId: "ws-decision-approve" },
  modify: { icon: Pencil, chosen: "warning-soft", testId: "ws-decision-modify" },
  bypass: { icon: Minus, chosen: "error-soft", testId: "ws-decision-bypass" },
} as const satisfies Record<Decision, { icon: LucideIcon; chosen: ButtonVariant; testId: string }>;

/** Props of {@link DecisionButton}. */
interface DecisionButtonProps {
  /** Which of the three. */
  decision: Decision;
  /** It is what is decided. */
  isChosen: boolean;
  /** It cannot be pressed now. */
  isOff: boolean;
  /** Pressed. */
  onPress: () => void;
}

/**
 * One of the three. They share a line at every width. Where it is narrow their
 * shares go by the length of the words, which wrap under the icon, and they are
 * higher: together they are never smaller than the labels of a small answer
 * (spec 04-02 §三向決策).
 */
function DecisionButton({ decision, isChosen, isOff, onPress }: DecisionButtonProps) {
  const { t } = useTranslation("common");
  const { icon: Icon, chosen, testId } = LOOKS[decision];
  return (
    <Button
      type="button"
      variant={isChosen ? chosen : "neutral-outline"}
      data-testid={testId}
      aria-pressed={isChosen}
      aria-disabled={isOff}
      onClick={onPress}
      className={cn(
        "h-auto min-h-11 min-w-0 flex-1 basis-0 px-3 whitespace-normal has-[>svg]:px-3 @max-[420px]/decision:min-h-18 @max-[420px]/decision:min-w-min @max-[420px]/decision:flex-auto @max-[420px]/decision:flex-col @max-[420px]/decision:gap-1 @max-[270px]/decision:px-1.5 @max-[270px]/decision:has-[>svg]:px-1.5",
        isChosen && "outline-2 -outline-offset-2 outline-current",
      )}
    >
      <Icon aria-hidden="true" />
      <span className="min-w-0 leading-[1.3] break-keep">{t(DECISION_WORDS[decision])}</span>
    </Button>
  );
}

/** Props of {@link Reason}. */
type ReasonProps = Pick<DecisionRowProps, "isDryRun" | "readOnly" | "onReason" | "onReasonDone"> & {
  /** What is written. */
  value: string;
};

/**
 * 「理由（選填）」. In a dry run it says all the time who will read it, from the
 * moment the field is there. At the limit nothing more goes in, and that is
 * said, too.
 */
function Reason({ value, isDryRun, readOnly, onReason, onReasonDone }: ReasonProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const id = useId();
  const limited = useLimitedText(value, onReason, REASON_MAX_LENGTH);
  const hint = "text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground";
  return (
    <div data-testid="ws-review-reason" className="mt-2.5 flex min-w-0 flex-col gap-(--space-xs)">
      <Label
        htmlFor={id}
        className="text-(length:--text-label) font-semibold text-muted-foreground"
      >
        {t("review.reason.label")}
      </Label>
      <Textarea
        id={id}
        rows={2}
        className="min-h-0"
        placeholder={t("review.reason.placeholder")}
        aria-describedby={isDryRun ? `${id}-visible` : undefined}
        readOnly={readOnly}
        value={limited.shown}
        {...limited.handlers}
        onBlur={onReasonDone}
      />
      {isDryRun ? (
        <p id={`${id}-visible`} data-testid="ws-reason-visible" className={hint}>
          {t("ruling.reasonVisible", { ns: "common" })}
        </p>
      ) : null}
      {textLength(value) >= REASON_MAX_LENGTH ? (
        <p role="status" className={hint}>
          {t("answer.textLimit", { max: countText(REASON_MAX_LENGTH) })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The decision on one output type (annotation-review-unit ui-design §決策,
 * §理由): 「通過」, 「修正」 and 「無法裁決」 across the whole line, and under them
 * the reason, for the two that take one. A second press takes a decision back.
 */
export function DecisionRow(props: DecisionRowProps) {
  const { name, isNamed, outputKey, made, onDecide, ...reason } = props;
  const { t } = useTranslation("annotationWorkspace");
  return (
    <div className="@container/decision min-w-0">
      {isNamed ? (
        <p
          aria-hidden="true"
          data-testid="ws-decision-type-label"
          className="mb-1.5 text-(length:--text-label) font-bold tracking-[0.04em] text-muted-foreground"
        >
          {name}
        </p>
      ) : null}
      <div
        role="group"
        aria-label={t("review.decision.group", { name })}
        data-review-part="decision"
        data-outputs={outputKey}
        className="flex items-stretch gap-1.5"
      >
        {DECISIONS.map((decision) => (
          <DecisionButton
            key={decision}
            decision={decision}
            isChosen={made.decision === decision}
            isOff={props.readOnly === true}
            onPress={() => {
              onDecide(decision);
            }}
          />
        ))}
      </div>
      {takesReason(made.decision) ? <Reason value={made.reason} {...reason} /> : null}
    </div>
  );
}
