import { useId } from "react";
import { useTranslation } from "react-i18next";

import { textLength } from "@/components/answer-controls/text-positions";
import { useLimitedText } from "@/components/answer-controls/use-limited-text";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { countText } from "../numbers";
import { BYPASS_REASON_MAX_LENGTH } from "./check-sent-answer";

/** Props of {@link BypassReason}. */
export interface BypassReasonProps {
  /** The reason. */
  value: string;
  /** The reason was written, with at most 500 characters. */
  onChange: (reason: string) => void;
  /** What is wrong with it; null for nothing. */
  error?: string | null;
  /** Only to be looked at. */
  readOnly?: boolean;
}

/**
 * Why an output type is bypassed (annotation-submission ui-design
 * §「無法判定」), under its tick: the name, the box, and who reads it, which is
 * said all the time. At the limit nothing more goes in, and that is said too.
 */
export function BypassReason({ value, onChange, error = null, readOnly }: BypassReasonProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const limited = useLimitedText(value, onChange, BYPASS_REASON_MAX_LENGTH);
  return (
    <div data-testid="bypass-reason" className="flex min-w-0 flex-col gap-0.5">
      <Label
        htmlFor={id}
        className="text-(length:--text-label) leading-(--leading-body-zh) font-semibold text-muted-foreground"
      >
        {t("bypassReason.label")}
      </Label>
      <Textarea
        id={id}
        rows={2}
        className="min-h-0 border-[1.5px] px-3 py-2.5"
        aria-describedby={error === null ? `${id}-help` : `${id}-error ${id}-help`}
        aria-invalid={error === null ? undefined : true}
        readOnly={readOnly}
        value={limited.shown}
        {...limited.handlers}
      />
      {error === null ? null : (
        <p
          id={`${id}-error`}
          data-testid="bypass-reason-error"
          className="text-(length:--text-label) text-error"
        >
          {error}
        </p>
      )}
      {readOnly !== true && textLength(value) >= BYPASS_REASON_MAX_LENGTH ? (
        <p role="status" className="text-(length:--text-label) text-muted-foreground">
          {t("answer.textLimit", { max: countText(BYPASS_REASON_MAX_LENGTH) })}
        </p>
      ) : null}
      <p
        id={`${id}-help`}
        data-testid="bypass-reason-help"
        className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
      >
        {t("bypassReason.help")}
      </p>
    </div>
  );
}
