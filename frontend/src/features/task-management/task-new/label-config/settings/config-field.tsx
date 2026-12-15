import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import { DimensionListEditor, SingleDimensionEditor } from "./dimension-cards";
import type { FieldEditorProps } from "./field-a11y";
import { InstructionField } from "./instruction-field";
import { LabelListEditor } from "./label-list-field";
import { NumberEditor } from "./number-field";
import { SnapUnitField } from "./snap-unit-field";
import { TagListEditor } from "./tag-list-field";
import { TaxonomyTreeField } from "./taxonomy-tree-field";
import { ToggleCard } from "./toggle-card";

/** One declared field of any kind. */
export type SettingField = TaskOutputSettings["fields"][number];

/**
 * One settings field, its editor chosen by `kind` alone (design D2; Q9): an
 * output type built from existing kinds needs no code here. The `never`
 * branch makes a new kind a type error until it has an editor.
 */
export function ConfigField(props: FieldEditorProps<SettingField>) {
  const { field } = props;
  switch (field.kind) {
    case "label_list":
      return <LabelListEditor {...props} field={field} />;
    case "label_tree":
      return <TaxonomyTreeField {...props} field={field} />;
    case "tag_list":
      return <TagListEditor {...props} field={field} />;
    case "choice":
      return <SnapUnitField {...props} field={field} />;
    case "boolean":
      return <ToggleCard {...props} field={field} />;
    case "number":
      return <NumberEditor {...props} field={field} />;
    case "text":
      return <InstructionField {...props} field={field} />;
    case "dimension":
      return <SingleDimensionEditor {...props} field={field} />;
    case "dimension_list":
      return <DimensionListEditor {...props} field={field} />;
    default: {
      const unknown: never = field;
      return unknown;
    }
  }
}
