/** Props of {@link FieldError}. */
export interface FieldErrorProps {
  /** The id the field's aria-describedby points at. */
  id: string;
  /** The prototype's data-testid for this message. */
  testId: string;
  /** Whether the message is shown. */
  show: boolean;
  /** The message. */
  children: string;
}

/**
 * A field's own message, below the field in the error colour (design/system
 * Input `.field-error`). The sign-in and register forms share it
 * (self-register ui-design §元件樹, frontend-agent-rules F5).
 */
export function FieldError({ id, testId, show, children }: FieldErrorProps) {
  if (!show) {
    return null;
  }
  return (
    <span id={id} data-testid={testId} className="text-(length:--text-label) text-error">
      {children}
    </span>
  );
}
