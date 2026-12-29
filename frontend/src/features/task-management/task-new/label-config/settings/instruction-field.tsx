import type { TextField } from "@/api/generated/label-suite.schemas";
import { Input } from "@/components/ui/input";

import { invalidProps, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";

/**
 * A `text` field: one line with the 「?」 help beside its label (ui-design
 * §設定面板「自由文字」), whose name stands in it while it is empty. No `maxlength`: whatever is typed stays, and the
 * blocker says which field is too long (S148; E3).
 */
export function InstructionField({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<TextField>) {
  const id = `${outputType}-${field.key}`;
  const message = messageAt([field.key]);
  const value = settings[field.key];

  return (
    <FieldFrame
      htmlFor={id}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
      id={id}
      message={message}
      hintAsHelp
    >
      <Input
        id={id}
        value={typeof value === "string" ? value : ""}
        placeholder={field.label}
        aria-required={field.required}
        className="h-9"
        onChange={(event) => {
          onChange(field.key, event.target.value);
        }}
        {...invalidProps(id, message)}
      />
    </FieldFrame>
  );
}
