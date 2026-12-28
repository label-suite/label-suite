import { useId, type ChangeEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Textarea } from "@/components/ui/textarea";

import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import { textLength } from "./text-positions";
import { useLimitedText } from "./use-limited-text";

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
  /**
   * Said beside the count at the limit. With it, what goes over is what was
   * just put in, never the end of the answer, and an input method is not cut
   * while it composes; absent, whatever is past the limit is cut at once.
   */
  limitMessage?: string;
  /** How the count is written, given the limit or null; the previews' way when absent. */
  counter?: (count: number, max: number | null) => string;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
}

/** Props of {@link AnswerBox}. */
interface AnswerBoxProps extends FreeTextControlProps {
  /** The id of its heading. */
  labelledBy: string;
}

/** The answer box, its count and, at the limit, the page's sentence. */
function AnswerBox(props: AnswerBoxProps) {
  const { value, onChange, maxLength, disabled = false, limitMessage, labelledBy } = props;
  const { readOnly = false } = props;
  const { t } = useTranslation("answerControls");
  const limited = useLimitedText(value, onChange, maxLength);
  const characters = textLength(value);
  const counter =
    props.counter ??
    ((count: number, max: number | null) =>
      max === null ? String(count) : t("count", { count, max }));
  const count = (
    <span className="self-end text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
      {counter(characters, maxLength)}
    </span>
  );
  const handlers =
    limitMessage === undefined
      ? {
          onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
            // The limit counts characters (code points), as the checker does, not UTF-16 units.
            const typed = event.target.value;
            onChange(maxLength === null ? typed : Array.from(typed).slice(0, maxLength).join(""));
          },
        }
      : limited.handlers;
  return (
    <div data-testid="free-text-response-area" className="flex flex-col gap-3.25">
      <Textarea
        className="border-[1.5px] px-3 py-2.5"
        data-testid="generation-answer-input"
        aria-labelledby={labelledBy}
        placeholder={readOnly ? undefined : t("answerPlaceholder")}
        value={readOnly ? value : limited.shown}
        disabled={disabled}
        {...(readOnly ? { readOnly } : handlers)}
      />
      {limitMessage === undefined ? (
        count
      ) : (
        <div className="flex items-baseline justify-end gap-(--space-sm)">
          {!readOnly && maxLength !== null && characters >= maxLength ? (
            <p role="status" className="min-w-0 text-(length:--text-label) text-muted-foreground">
              {limitMessage}
            </p>
          ) : null}
          {count}
        </div>
      )}
    </div>
  );
}

/**
 * Free text (ui-design §八種預覽互動「自由文字」), top to bottom: the input
 * instruction as a heading, the question, the response instruction, the
 * answer box and its count. The headings are the creator's words, never column
 * names (S122), and a cleared one stays empty (S155).
 */
export function FreeTextControl(props: FreeTextControlProps) {
  const { instructions, content, notice, headingLevel = 5 } = props;
  const id = useId();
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
        <AnswerBox {...props} labelledBy={`${id}-output`} />
      </div>
    </div>
  );
}
