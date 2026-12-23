import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { sourceKey } from "../dataset/record-source";
import { draftConditions } from "../draft-conditions";
import { useConditionText } from "../use-condition-text";
import {
  currentRoles,
  inputFieldCount,
  openColumns,
  type TaskNewDraft,
} from "../draft-transitions";
import type { FieldRoles } from "../field-role";
import type { StepOneConditions } from "../step-one-conditions";
import {
  selectListTitle,
  setDialogueEnabled,
  setDialogueField,
  setFieldRole,
  setRecordSource,
  useTaskNewDraft,
} from "../task-new-draft-store";
import { DialogueFields } from "./dialogue-fields";
import { detectDialogue, type DialogueDetection } from "./dialogue-detect";
import { FieldPreviewTable } from "./field-preview-table";
import { listTitleOptions, listTitlePreview, type ListTitleDialogue } from "./list-title";
import { ListTitlePreview } from "./list-title-preview";
import { RecordSourceBar } from "./record-source-bar";

/** Props of {@link FieldPreview}. */
export interface FieldPreviewProps {
  /** The creation options: the input types and limits the messages use. */
  options: TaskCreationOptionsData;
}

/** What the preview derives from the draft. */
interface PreviewState {
  /** The current source's roles. */
  roles: FieldRoles;
  /** The current source's columns. */
  columns: readonly string[];
  /** Those no file protects; only these can title an item. */
  titleColumns: readonly string[];
  /** The step-one conditions. */
  conditions: StepOneConditions;
  /** The dialogue detection for the current roles. */
  detection: DialogueDetection | null;
  /** The confirmed dialogue column and text field, which titles items in auto. */
  dialogue: ListTitleDialogue | null;
}

function previewState(draft: TaskNewDraft, options: TaskCreationOptionsData): PreviewState {
  const { roles } = currentRoles(draft);
  const columns = draft.dataset.profile?.columns ?? [];
  const { column, declined, mapping } = draft.dialogue;
  return {
    roles,
    columns,
    titleColumns: openColumns(draft),
    conditions: draftConditions(draft, options),
    detection: detectDialogue(
      draft.dataset.views.shapeRows,
      columns,
      roles,
      inputFieldCount(draft, options),
    ),
    dialogue:
      column !== null && !declined && mapping.text !== null ? { column, text: mapping.text } : null,
  };
}

/**
 * The field preview (ui-design §欄位預覽區; Q1): once a file is read, the
 * title row with the total, the record source row (with the list title), the
 * table, then below it the Input count line, the labeling list preview and the
 * dialogue section. Without records only the source row and its error show.
 */
export function FieldPreview({ options }: FieldPreviewProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const countId = useId();
  const draft = useTaskNewDraft();
  const conditionText = useConditionText();
  if (!draft.files.some((file) => file.status === "ready")) return null;

  const { dataset } = draft;
  const { profile, views } = dataset;
  const { roles, titleColumns, conditions, detection, dialogue } = previewState(draft, options);
  const countMessage = conditions.fields.inputCount;
  const sourceMessage = conditions.fields.recordSource;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-(--space-md)">
      <div className="flex flex-wrap items-baseline justify-between gap-(--space-sm)">
        <h3 id={titleId} className="text-(length:--text-caption) font-semibold text-foreground">
          {t("fieldPreview.title")}
        </h3>
        <p className="text-(length:--text-label) text-muted-foreground">
          {t("fieldPreview.hint", { n: profile?.total ?? 0 })}
        </p>
      </div>
      <RecordSourceBar
        candidates={dataset.candidates}
        current={draft.sourcePath === null ? null : sourceKey(draft.sourcePath)}
        onSourceChange={(key) => {
          const path = dataset.candidates.find((candidate) => candidate.key === key)?.path;
          if (path !== undefined) setRecordSource(path);
        }}
        filesWithoutRecords={dataset.filesWithoutRecords}
        message={sourceMessage === null ? null : conditionText(sourceMessage)}
        listTitleOptions={
          profile === null
            ? null
            : listTitleOptions(dataset.objectArrayColumns, titleColumns, roles)
        }
        listTitle={draft.listTitle}
        onListTitleChange={selectListTitle}
      />
      {profile === null ? null : (
        <>
          <FieldPreviewTable
            rows={views.tableRows}
            profile={profile}
            roles={roles}
            showFeedback={conditions.settled}
            onRoleChange={setFieldRole}
            labelledBy={titleId}
          />
          {countMessage === null ? null : (
            <FieldError id={countId} testId="input-count-error" show>
              {conditionText(countMessage)}
            </FieldError>
          )}
          <ListTitlePreview
            lines={listTitlePreview(
              views.titleRows,
              draft.listTitle.field,
              titleColumns,
              roles,
              dialogue,
            )}
          />
          {detection === null || draft.dialogue.column === null ? null : (
            <DialogueFields
              dialogue={draft.dialogue}
              detection={detection}
              onEnabledChange={setDialogueEnabled}
              onFieldChange={setDialogueField}
            />
          )}
        </>
      )}
    </section>
  );
}
