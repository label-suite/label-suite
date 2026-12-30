import { useId } from "react";
import { useTranslation } from "react-i18next";

import { textLength } from "@/components/answer-controls/text-positions";
import { useLimitedText } from "@/components/answer-controls/use-limited-text";
import { Textarea } from "@/components/ui/textarea";

/** The most characters of a reason (spec 04-02 Q118); the platform takes no more either. */
export const RULING_REASON_MAX_LENGTH = 500;

/** Props of {@link RulingReason}. */
export interface RulingReasonProps {
  /** The id of the item's name, which tells this field from the others. */
  nameId: string;
  /** What is written. */
  value: string;
  /** It was written, with at most 500 characters. */
  onChange: (reason: string) => void;
  /** It can only be read: the ruling is on its way. */
  readOnly?: boolean;
  /** The id of what says who will read it. */
  audienceId?: string;
  /** What is asked for; 「裁定理由（選填）」 when it is left out. */
  label?: string;
  /** Names the field for the tests and the comparison with the prototype. */
  testId?: string;
}

/**
 * The reason of a ruling, or of what a project leader decides. At the limit nothing more goes in, and that is said, as for
 * the reason of a review.
 */
export function RulingReason(props: RulingReasonProps) {
  const { nameId, value, onChange, readOnly, audienceId } = props;
  const { t } = useTranslation("common");
  const { label = t("ruling.reason"), testId = "ws-arbitration-reason" } = props;
  const id = useId();
  const limited = useLimitedText(value, onChange, RULING_REASON_MAX_LENGTH);
  const isFull = textLength(value) >= RULING_REASON_MAX_LENGTH;
  return (
    <div className="mb-(--space-sm) flex min-w-0 flex-col gap-(--space-xs)">
      <span id={id} className="sr-only">
        {label}
      </span>
      <Textarea
        rows={2}
        data-testid={testId}
        className="min-h-0"
        aria-labelledby={`${nameId} ${id}`}
        aria-describedby={audienceId}
        placeholder={label}
        readOnly={readOnly}
        value={limited.shown}
        {...limited.handlers}
      />
      {isFull ? (
        <p
          role="status"
          className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
        >
          {t("ruling.reasonLimit", { max: String(RULING_REASON_MAX_LENGTH) })}
        </p>
      ) : null}
    </div>
  );
}
