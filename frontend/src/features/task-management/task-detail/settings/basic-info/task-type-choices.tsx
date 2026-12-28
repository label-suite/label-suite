import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";

import { OutputSelectionFields } from "../../../task-new/output-selection/output-selection-fields";
import type { BasicInfoValues } from "../settings-edit-store";
import { BASIC_FIELD_IDS } from "./basic-info-form";

/** The output types of `categories` in the options. */
function outputsOf(options: TaskCreationOptionsData, categories: readonly string[]): Set<string> {
  return new Set(
    options.categories
      .filter((category) => categories.includes(category.key))
      .flatMap((category) => category.outputTypes.map((type) => type.key)),
  );
}

/** The three choices. */
export type TaskTypeValue = Pick<
  BasicInfoValues,
  "categoryKeys" | "inputTypeKey" | "outputTypeKeys"
>;

/** Props of {@link TaskTypeChoices}. */
export interface TaskTypeChoicesProps {
  /** The settings options. */
  options: TaskCreationOptionsData;
  /** The choices as edited. */
  value: TaskTypeValue;
  /** The message under the choices, or null. */
  error: string | null;
  /** The three choices changed. */
  onChange: (value: TaskTypeValue) => void;
}

/**
 * 「任務類型」: the three choices as one required group, which its message
 * describes and marks invalid; taking a category off drops its output types.
 */
export function TaskTypeChoices({ options, value, error, onChange }: TaskTypeChoicesProps) {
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
        value={value}
        inputTypeMessage={null}
        onCategoryKeys={(categoryKeys) => {
          const allowed = outputsOf(options, categoryKeys);
          const outputTypeKeys = value.outputTypeKeys.filter((key) => allowed.has(key));
          onChange({ ...value, categoryKeys, outputTypeKeys });
        }}
        onInputTypeKey={(inputTypeKey) => {
          onChange({ ...value, inputTypeKey });
        }}
        onOutputTypeKeys={(outputTypeKeys) => {
          onChange({ ...value, outputTypeKeys });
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
