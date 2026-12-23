import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Textarea } from "@/components/ui/textarea";

import { ControlHeading, type ControlHeadingLevel } from "./control-heading";

/** Props of {@link FreeTextControl}. */
export interface FreeTextControlProps {
  /** The creator's two headings; an emptied one stays empty. */
  instructions: { input: string; output: string };
  /** The question under the first heading; null leaves it out. */
  content: ReactNode;
  /** The answer. */
  value: string;
  /** The answer was typed, cut at the limit. */
  onChange: (value: string) => void;
  /** The most characters taken; null for any number. */
  maxLength: number | null;
  /** What the page says above the answer box, such as why it is empty. */
  notice?: ReactNode;
  /** 「無法判定」 is ticked: only the answer box is disabled. */
  disabled?: boolean;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
}

/**
 * Free text (ui-design §八種預覽互動「自由文字」), top to bottom: the input
 * instruction as a heading, the question, the response instruction, the
 * answer box and its count. The headings are the creator's words, never column
 * names (S122), and a cleared one stays empty (S155).
 */
export function FreeTextControl({
  instructions,
  content,
  value,
  onChange,
  maxLength,
  notice,
  disabled = false,
  headingLevel = 5,
}: FreeTextControlProps) {
  const { t } = useTranslation("answerControls");
  const id = useId();
  const characters = Array.from(value).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <ControlHeading
          level={headingLevel}
          testId="free-text-input-instruction"
          className="min-h-5"
        >
          {instructions.input}
        </ControlHeading>
        {content}
      </div>
      <div className="flex flex-col gap-1.5">
        <ControlHeading
          level={headingLevel}
          id={`${id}-output`}
          testId="free-text-output-instruction"
          className="min-h-5"
        >
          {instructions.output}
        </ControlHeading>
        {notice}
        <div data-testid="free-text-response-area" className="flex flex-col gap-3.25">
          <Textarea
            className="border-[1.5px] px-3 py-2.5"
            data-testid="generation-answer-input"
            aria-labelledby={`${id}-output`}
            placeholder={t("answerPlaceholder")}
            value={value}
            disabled={disabled}
            onChange={(event) => {
              // The limit counts characters (code points), as the checker does, not UTF-16 units.
              const typed = Array.from(event.target.value);
              onChange(
                maxLength === null ? event.target.value : typed.slice(0, maxLength).join(""),
              );
            }}
          />
          <span className="self-end text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
            {maxLength === null
              ? String(characters)
              : t("count", { count: characters, max: maxLength })}
          </span>
        </div>
      </div>
    </div>
  );
}
