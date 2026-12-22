import { FieldError } from "@/components/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Props of {@link DialogTextField}. */
export interface DialogTextFieldProps {
  /** The field's id in the page; its message's id derives from it. */
  id: string;
  /** Its name, translated. */
  label: string;
  /** Its text. */
  value: string;
  /** Whether it must be filled in; false when left out. */
  required?: boolean;
  /** What is wrong with it, translated; null when nothing is. */
  error: string | null;
  /** The message's test id. */
  errorTestId: string;
  /** While the dialog is being sent. */
  readOnly: boolean;
  /** Its text changed. */
  onChange: (value: string) => void;
}

/**
 * One multi-line field of the overview's dialogs (ui-design §元件樹
 * DialogTextField): its name, its text and its own message below it.
 */
export function DialogTextField({
  id,
  label,
  value,
  required = false,
  error,
  errorTestId,
  readOnly,
  onChange,
}: DialogTextFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <Label
        htmlFor={id}
        className="gap-0.5 text-(length:--text-label) leading-normal font-semibold tracking-wide text-muted-foreground uppercase"
      >
        {label}
        {required ? (
          <span aria-hidden="true" className="text-error">
            *
          </span>
        ) : null}
      </Label>
      <Textarea
        id={id}
        value={value}
        readOnly={readOnly}
        aria-required={required ? "true" : undefined}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? undefined : errorId}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldError id={errorId} testId={errorTestId} show={error !== null}>
        {error ?? ""}
      </FieldError>
    </div>
  );
}
