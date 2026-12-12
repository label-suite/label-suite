import type { ChoiceField } from "@/api/generated/label-suite.schemas";
import { NativeSelect } from "@/components/ui/list-toolbar";

import { invalidProps, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";

/**
 * A `choice` field as a native select (ui-design §設定面板「選取吸附」): the
 * declaration's options in order, its hint below. Switching it changes only
 * where later drags land; it never touches the preview's marks (S92).
 */
export function SnapUnitField({
  field,
  outputType,
  settings,
  onChange,
  blocker,
}: FieldEditorProps<ChoiceField>) {
  const id = `${outputType}-${field.key}`;
  const value = settings[field.key];

  return (
    <FieldFrame
      htmlFor={id}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
    >
      <NativeSelect
        id={id}
        value={typeof value === "string" ? value : ""}
        aria-required={field.required}
        aria-describedby={field.hint === null ? undefined : `${id}-hint`}
        wrapperClassName="w-full"
        onChange={(event) => {
          onChange(field.key, event.target.value);
        }}
        {...invalidProps(blocker, [field.key])}
      >
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </FieldFrame>
  );
}
