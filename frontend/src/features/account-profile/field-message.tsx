/** Props of {@link FieldMessage}. */
export interface FieldMessageProps {
  /** The id the field points at with `aria-describedby`. */
  id: string;
  /** The sentence; nothing is drawn without one. */
  message: string | undefined;
}

/**
 * A field's error sentence (ui-design.md §表單驗證錯誤): `role="alert"`, in
 * the error colour, under the field it describes.
 */
export function FieldMessage({ id, message }: FieldMessageProps) {
  if (message === undefined) return null;
  return (
    <p id={id} role="alert" className="text-(length:--text-label) text-error">
      {message}
    </p>
  );
}
