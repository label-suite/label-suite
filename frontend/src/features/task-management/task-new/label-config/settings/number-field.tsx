import type { NumberField } from "@/api/generated/label-suite.schemas";
import { Input } from "@/components/ui/input";

import { invalidProps, numberOrNull, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";

/** A `number` field as a number input; an empty box stores null. */
export function NumberEditor({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<NumberField>) {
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
    >
      <Input
        id={id}
        type="number"
        min={field.minimum ?? undefined}
        step={field.integer ? 1 : "any"}
        value={typeof value === "number" ? value : ""}
        aria-required={field.required}
        className="h-9"
        onChange={(event) => {
          onChange(field.key, numberOrNull(event.target));
        }}
        {...invalidProps(id, message, field.hint === null ? null : `${id}-hint`)}
      />
    </FieldFrame>
  );
}
