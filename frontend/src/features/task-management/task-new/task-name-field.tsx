import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Props of {@link TaskNameField}. */
export interface TaskNameFieldProps {
  /** The name as typed. */
  value: string;
  /** The creation options' `limits.taskNameMaxLength`. */
  maxLength: number;
  /** Called with the new name, cut to `maxLength`. */
  onChange: (value: string) => void;
  /** The input's id, for a caller that moves focus to it; generated when absent. */
  inputId?: string;
  /**
   * A message under the field that marks it invalid (task-settings-edit
   * ui-design §畫面狀態 表單驗證); New Task never passes one (Q22, S06).
   */
  error?: string | null;
}

/**
 * The task name (ui-design §任務名稱; spec 「任務名稱」): one line, required,
 * cut at the limit with a 「{n} / 100」 count. A blank name never shows red
 * (Q22, S06), and a name equal to another task's is fine.
 */
export function TaskNameField({
  value,
  maxLength,
  onChange,
  inputId: givenId,
  error = null,
}: TaskNameFieldProps) {
  const { t } = useTranslation("taskNew");
  const ownId = useId();
  const inputId = givenId ?? ownId;
  const countId = useId();
  const errorId = useId();

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <Label htmlFor={inputId} className="text-(length:--text-meta) font-semibold">
        <span>
          {t("taskName.label")}
          <span aria-hidden="true" className="ml-0.5 text-error">
            *
          </span>
        </span>
      </Label>
      <Input
        id={inputId}
        value={value}
        maxLength={maxLength}
        placeholder={t("taskName.placeholder")}
        aria-required="true"
        aria-describedby={error === null ? countId : `${countId} ${errorId}`}
        aria-invalid={error === null ? undefined : true}
        onChange={(event) => {
          onChange(event.target.value.slice(0, maxLength));
        }}
      />
      <p id={countId} className="self-end text-(length:--text-meta) text-muted-foreground">
        {t("taskName.count", { n: value.length, max: maxLength })}
      </p>
      {error === null ? null : (
        <FieldError id={errorId} testId="task-name-error" show>
          {error}
        </FieldError>
      )}
    </div>
  );
}
