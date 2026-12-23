import { useId } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";

import { DialogueFields } from "../../../task-new/field-preview/dialogue-fields";
import { OutputSelectionFields } from "../../../task-new/output-selection/output-selection-fields";
import { TaskNameField } from "../../../task-new/task-name-field";
import type { BasicInfoValues } from "../settings-edit-store";
import {
  BASIC_FIELD_IDS,
  type BasicErrors,
  type BasicField,
  type FieldMessage,
} from "./basic-info-form";
import { DatasetSummaryField } from "./dataset-summary-field";
import { FieldRoleList } from "./field-role-list";

/** Props of {@link BasicInfoEditor}. */
export interface BasicInfoEditorProps {
  /** The stored settings: the dialogue mapping and the list title. */
  detail: TaskSettingsDetailData;
  /** The settings options. */
  options: TaskCreationOptionsData;
  /** The values as edited. */
  draft: BasicInfoValues;
  /** Each marked field's message. */
  errors: BasicErrors;
  /** True while a save is out: the fields take no input. */
  saving: boolean;
  /** The draft changed, in `field` (null for the dialogue tick). */
  onChange: (draft: BasicInfoValues, field: BasicField | null) => void;
}

/** The output types of `categories` in the options. */
function outputsOf(options: TaskCreationOptionsData, categories: readonly string[]): Set<string> {
  return new Set(
    options.categories
      .filter((category) => categories.includes(category.key))
      .flatMap((category) => category.outputTypes.map((type) => type.key)),
  );
}

/** Props of {@link TaskTypeChoices}. */
interface TaskTypeChoicesProps {
  /** The settings options. */
  options: TaskCreationOptionsData;
  /** The values as edited. */
  draft: BasicInfoValues;
  /** The message under the choices, or null. */
  error: string | null;
  /** The three choices changed. */
  onChange: (draft: BasicInfoValues) => void;
}

/**
 * 「任務類型」: the three choices as one required group, which its message
 * describes and marks invalid; taking a category off drops its output types.
 */
function TaskTypeChoices({ options, draft, error, onChange }: TaskTypeChoicesProps) {
  const { t } = useTranslation("taskDetail");
  const errorId = useId();
  const titleId = useId();
  return (
    <div
      id={BASIC_FIELD_IDS.selection}
      role="group"
      aria-labelledby={titleId}
      aria-describedby={error === null ? undefined : errorId}
      aria-invalid={error === null ? undefined : true}
      aria-required="true"
      className="flex flex-col gap-(--space-sm)"
    >
      <h3 id={titleId} className="text-(length:--text-meta) font-semibold text-foreground">
        {t("settings.basic.rows.taskType")}
        <span aria-hidden="true" className="ml-0.5 text-error">
          *
        </span>
        <span className="sr-only">{t("settings.required")}</span>
      </h3>
      <OutputSelectionFields
        options={options}
        value={draft}
        inputTypeMessage={null}
        onCategoryKeys={(categoryKeys) => {
          const allowed = outputsOf(options, categoryKeys);
          const outputTypeKeys = draft.outputTypeKeys.filter((key) => allowed.has(key));
          onChange({ ...draft, categoryKeys, outputTypeKeys });
        }}
        onInputTypeKey={(inputTypeKey) => {
          onChange({ ...draft, inputTypeKey });
        }}
        onOutputTypeKeys={(outputTypeKeys) => {
          onChange({ ...draft, outputTypeKeys });
        }}
      />
      {error === null ? null : (
        <FieldError id={errorId} testId="task-type-error" show>
          {error}
        </FieldError>
      )}
    </div>
  );
}

/**
 * The basics in edit (ui-design §元件樹 BasicInfoEditor; spec 03-03 §基本資料
 * 第 4–13 條; W2–W4): the task name with its count, the dataset as 「—」, the
 * stored columns' roles, the dialogue section when a mapping is stored (its
 * mapping as text), and the three choices. Taking a category off drops its
 * output types. Each field's message sits below it.
 */
export function BasicInfoEditor({
  detail,
  options,
  draft,
  errors,
  saving,
  onChange,
}: BasicInfoEditorProps) {
  const { t } = useTranslation("taskDetail");
  const text = (message: FieldMessage | undefined) =>
    message === undefined ? null : t(message.key, message.values ?? {});
  const thread = detail.threadFields;

  return (
    <div
      inert={saving}
      aria-disabled={saving ? true : undefined}
      className="flex min-w-0 flex-col gap-(--space-lg)"
    >
      <TaskNameField
        inputId={BASIC_FIELD_IDS.name}
        value={draft.name}
        maxLength={options.limits.taskNameMaxLength}
        error={text(errors.name)}
        onChange={(name) => {
          onChange({ ...draft, name }, "name");
        }}
      />
      <DatasetSummaryField />
      <FieldRoleList
        order={detail.fieldOrder}
        roles={draft.fieldRoles}
        firstSelectId={BASIC_FIELD_IDS.roles}
        error={text(errors.roles)}
        onChange={(column, role) => {
          onChange({ ...draft, fieldRoles: { ...draft.fieldRoles, [column]: role } }, "roles");
        }}
      />
      {thread === null ? null : (
        <DialogueFields
          readOnlyMapping
          dialogue={{
            column: thread.column,
            declined: !draft.threadEnabled,
            mapping: {
              text: thread.text,
              speaker: thread.speaker,
              turnId: thread.turnId,
              replyTo: thread.replyTo,
            },
          }}
          detection={{ column: thread.column, textKeys: [], turnIdKeys: [], replyKeys: [] }}
          onEnabledChange={(enabled) => {
            onChange({ ...draft, threadEnabled: enabled }, null);
          }}
          onFieldChange={() => undefined}
        />
      )}
      <TaskTypeChoices
        options={options}
        draft={draft}
        error={text(errors.selection)}
        onChange={(next) => {
          onChange(next, "selection");
        }}
      />
    </div>
  );
}
