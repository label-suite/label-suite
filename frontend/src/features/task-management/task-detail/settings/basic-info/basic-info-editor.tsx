import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { datasetErrorLines } from "../../../dataset-classification/dataset-error-text";
import type { RevealedFile } from "../../../dataset-classification/dataset-classification";
import { DialogueFields } from "../../../task-new/field-preview/dialogue-fields";
import { FieldPreview } from "../../../task-new/field-preview/field-preview";
import { currentRoles } from "../../../task-new/dataset-draft";
import { TaskNameField } from "../../../task-new/task-name-field";
import { useConditionText } from "../../../task-new/use-condition-text";
import type { BasicInfoValues } from "../settings-edit-store";
import { lostColumns, type BasicDataset } from "./basic-dataset";
import {
  BASIC_FIELD_IDS,
  dataConditions,
  datasetDraftOf,
  newFilesClassification,
  type BasicErrors,
  type BasicField,
  type FieldMessage,
} from "./basic-info-form";
import { DatasetEditField } from "./dataset-edit-field";
import { FieldRoleList } from "./field-role-list";
import { NewFilesClassification } from "./new-files-classification";
import { TaskTypeChoices } from "./task-type-choices";
import type { BasicDatasetActions, BasicDatasetRead } from "./use-basic-dataset";

/** Props of {@link BasicInfoEditor}. */
export interface BasicInfoEditorProps {
  /** The stored settings: the stored columns' order and the total. */
  detail: TaskSettingsDetailData;
  /** The settings options. */
  options: TaskCreationOptionsData;
  /** The values as edited. */
  values: BasicInfoValues;
  /** The read of the imported files. */
  read: BasicDatasetRead;
  /** The caller may import files. */
  canReplace: boolean;
  /** What the dataset's controls do. */
  actions: BasicDatasetActions;
  /** The new file 「儲存」 stopped at. */
  reveal: RevealedFile | null;
  /** Each marked field's message. */
  errors: BasicErrors;
  /** True while a save is out: the fields take no input. */
  saving: boolean;
  /** The name or the task type changed, in `field`. */
  onChange: (change: Partial<BasicInfoValues>, field: BasicField) => void;
}

/** Writes a field's message, a line each; none for none. */
function useMessageLines(): (message: FieldMessage | undefined) => string[] {
  const { t } = useTranslation("taskDetail");
  const { t: tn, i18n } = useTranslation(["taskNew", "taskDetail"]);
  const conditionText = useConditionText();
  return (message) => {
    // An incomplete file says what it lacks in its own classification.
    if (message === undefined || "fileId" in message) return [];
    if ("condition" in message) return [conditionText(message.condition)];
    if ("key" in message) return [t(message.key, message.values ?? {})];
    return datasetErrorLines(message.refused, message.context, tn, i18n.language).lines;
  };
}

/** The same as one sentence; null for none. */
function useMessageText(): (message: FieldMessage | undefined) => string | null {
  const lines = useMessageLines();
  return (message) => lines(message)[0] ?? null;
}

/**
 * What happened to the roles without being asked (ui-design N13, N27), in one
 * polite live region that is always there, so each sentence is read out once.
 */
function RoleNotes({ data }: { data: BasicDataset }) {
  const { t } = useTranslation("taskDetail");
  const lost = lostColumns(data).join(t("settings.basic.dataset.columnSeparator"));
  const lines = [
    ...(data.rolesReset ? [t("settings.basic.dataset.rolesReset")] : []),
    ...(lost === "" ? [] : [t("settings.basic.dataset.lostRole", { column: lost })]),
  ];
  return (
    <div aria-live="polite" className="text-(length:--text-meta) text-warning">
      {lines.map((line) => (
        <p key={line} className="[overflow-wrap:anywhere]">
          {line}
        </p>
      ))}
    </div>
  );
}

/** Props of {@link StoredColumns}. */
type StoredColumnsProps = Pick<BasicInfoEditorProps, "detail" | "values" | "actions" | "errors">;

/** Without the right to view the dataset: the stored columns' roles and the stored mapping. */
function StoredColumns({ detail, values, actions, errors }: StoredColumnsProps) {
  const { t } = useTranslation("taskNew");
  const text = useMessageText();
  const { data } = values;
  const { roles } = currentRoles(datasetDraftOf(values));
  return (
    <>
      <FieldRoleList
        order={detail.fieldOrder}
        roles={roles}
        firstSelectId={BASIC_FIELD_IDS.roles}
        error={text(errors.roles)}
        onChange={actions.preview.onRoleChange}
      />
      {data.listTitle.stale ? (
        <p className="text-(length:--text-meta) text-warning">
          {t("fieldPreview.listTitle.reverted")}
        </p>
      ) : null}
      {data.storedDialogue == null || data.dialogue.column === null ? null : (
        <DialogueFields
          readOnlyMapping
          dialogue={data.dialogue}
          detection={data.storedDialogue.detection}
          onEnabledChange={actions.preview.onDialogueEnabledChange}
          onFieldChange={actions.preview.onDialogueFieldChange}
        />
      )}
    </>
  );
}

/** The columns: the field preview once the files are read, or only what is stored. */
function Columns(props: BasicInfoEditorProps) {
  const { options, values, read, actions, errors } = props;
  const { t } = useTranslation("taskNew");
  const text = useMessageText();
  const lines = useMessageLines();
  const { data } = values;
  if (read.phase === "denied") return <StoredColumns {...props} />;
  const anyFile = data.kept.length > 0 || data.files.some((file) => file.status === "ready");
  if (read.phase !== "ready" || !anyFile) return null;
  const { fields, settled } = dataConditions(values, options);
  return (
    <FieldPreview
      draft={datasetDraftOf(values)}
      options={options}
      actions={actions.preview}
      messages={{
        recordSource:
          fields.recordSource === null ? null : text({ condition: fields.recordSource }),
        inputCount: lines(errors.roles),
      }}
      showFeedback={settled}
      sourceNote={data.kept.length > 0 ? t("dataset.platform.rowSourceFixed") : null}
      firstRoleId={BASIC_FIELD_IDS.roles}
      notes={<RoleNotes data={data} />}
    />
  );
}

/**
 * The basics in edit (ui-design §元件樹 BasicInfoEditor; spec 03-03 §基本資料
 * 第 4–17 條), laid out as New Task's first step: the name, the files, the
 * field preview, the classification of the files just added and the three choices. Each field's message sits below it.
 */
export function BasicInfoEditor(props: BasicInfoEditorProps) {
  const { detail, options, values, errors, saving, actions, onChange } = props;
  const text = useMessageText();
  const lines = useMessageLines();
  const classification = newFilesClassification(values, options);
  return (
    <div
      inert={saving}
      aria-disabled={saving ? true : undefined}
      className="flex min-w-0 flex-col gap-(--space-lg)"
    >
      <TaskNameField
        inputId={BASIC_FIELD_IDS.name}
        value={values.name}
        maxLength={options.limits.taskNameMaxLength}
        error={text(errors.name)}
        onChange={(name) => {
          onChange({ name }, "name");
        }}
      />
      <DatasetEditField
        data={values.data}
        read={props.read}
        total={detail.totalItemCount}
        canReplace={props.canReplace}
        actions={actions}
        errors={lines(errors.dataset)}
      />
      <Columns {...props} />
      {classification.files.length === 0 ? null : (
        <NewFilesClassification
          values={values}
          classification={classification}
          limits={options.limits}
          actions={actions}
          reveal={props.reveal}
          errors={lines(errors.classification)}
        />
      )}
      <TaskTypeChoices
        options={options}
        value={values}
        error={text(errors.selection)}
        onChange={({ categoryKeys, inputTypeKey, outputTypeKeys }) => {
          if (inputTypeKey !== values.inputTypeKey) actions.chooseInputType(inputTypeKey);
          onChange({ categoryKeys, outputTypeKeys }, "selection");
        }}
      />
    </div>
  );
}
