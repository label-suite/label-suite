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
 * Input `.field-error`). Shared by the auth forms and the task creation
 * form, so it lives in components/ (frontend-agent-rules F5; task-new-basics
 * design D8). A long word without a space wraps instead of widening the page. No `role="alert"`: a page announces through its own live region.
 */
export function FieldError({ id, testId, show, children }: FieldErrorProps) {
  if (!show) {
    return null;
  }
  return (
    <span
      id={id}
      data-testid={testId}
      className="min-w-0 text-(length:--text-label) wrap-anywhere text-error"
    >
      {children}
    </span>
  );
}
