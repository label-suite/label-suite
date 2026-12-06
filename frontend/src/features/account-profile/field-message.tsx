import { TraceIdLine } from "@/components/trace-id-line";

/** Props of {@link FieldMessage}. */
export interface FieldMessageProps {
  /** The id the field points at with `aria-describedby`; it stays on the sentence alone. */
  id: string;
  /** The sentence; nothing is drawn without one. */
  message: string | undefined;
  /**
   * A section-level generic error's trace id, drawn as a line under the
   * sentence (error-trace-id design D4). Field-level messages never pass it;
   * omitted or null keeps the single sentence.
   */
  traceId?: string | null;
}

/** The sentence's look: the error colour at label size. */
const SENTENCE_CLASS = "text-(length:--text-label) text-error";

/**
 * A field's or a section's error sentence (ui-design.md §表單驗證錯誤):
 * `role="alert"`, in the error colour, under what it describes. With a trace
 * id the alert becomes a container holding the sentence, which keeps the id
 * so `aria-describedby` reads the sentence only, and the trace id line under
 * it (error-trace-id ui-design §四種呈現怎麼放這一行 C).
 */
export function FieldMessage({ id, message, traceId = null }: FieldMessageProps) {
  if (message === undefined) return null;
  if (traceId === null || traceId === "") {
    return (
      <p id={id} role="alert" className={SENTENCE_CLASS}>
        {message}
      </p>
    );
  }
  return (
    <div role="alert" className="grid justify-items-start gap-(--space-xs)">
      <p id={id} className={SENTENCE_CLASS}>
        {message}
      </p>
      <TraceIdLine traceId={traceId} />
    </div>
  );
}
