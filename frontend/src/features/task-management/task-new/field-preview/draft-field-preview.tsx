import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { draftConditions } from "../draft-conditions";
import {
  selectListTitle,
  setDialogueEnabled,
  setDialogueField,
  setFieldRole,
  setRecordSource,
  useTaskNewDraft,
} from "../task-new-draft-store";
import { useConditionText } from "../use-condition-text";
import { FieldPreview, type FieldPreviewActions } from "./field-preview";

/** Props of {@link DraftFieldPreview}. */
export interface DraftFieldPreviewProps {
  /** The creation options: the input types and limits the messages use. */
  options: TaskCreationOptionsData;
}

const ACTIONS: FieldPreviewActions = {
  onSourceChange: setRecordSource,
  onListTitleChange: selectListTitle,
  onRoleChange: setFieldRole,
  onDialogueEnabledChange: setDialogueEnabled,
  onDialogueFieldChange: setDialogueField,
};

/** New Task's field preview: {@link FieldPreview} over the page's draft, once a file is read. */
export function DraftFieldPreview({ options }: DraftFieldPreviewProps) {
  const draft = useTaskNewDraft();
  const text = useConditionText();
  if (!draft.files.some((file) => file.status === "ready")) return null;
  const { fields, settled } = draftConditions(draft, options);
  return (
    <FieldPreview
      draft={draft}
      options={options}
      actions={ACTIONS}
      messages={{
        recordSource: fields.recordSource === null ? null : text(fields.recordSource),
        inputCount: fields.inputCount === null ? null : text(fields.inputCount),
      }}
      showFeedback={settled}
    />
  );
}
