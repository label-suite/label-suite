import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { errorIdOf, FIELD_ERROR_TEST_ID } from "./field-a11y";

/** Props of {@link FieldFrame}. */
export interface FieldFrameProps {
  /** The control's id; the label points at it. Null for a group without one control. */
  htmlFor: string | null;
  /** The label's id, for a group named by it. */
  labelId: string;
  /** The field's label from the declaration. */
  label: string;
  /** Required fields show a star. */
  required: boolean;
  /** The hint from the declaration, shown below the control. */
  hint: string | null;
  /** The hint's id, for the control's description. */
  hintId: string;
  /** Show the hint in a 「?」 tooltip beside the label instead of below the control. */
  hintAsHelp?: boolean;
  /** The field's id: its message's id starts with it. */
  id: string;
  /** What is wrong with the field, shown below the hint; null when nothing is. */
  message: string | null;
  /** The control. */
  children: ReactNode;
}

const LABEL_CLASSES = "text-(length:--text-label) font-medium text-foreground";

/** The red star behind a required field's label; `aria-required` says it to a screen reader. */
export function RequiredStar() {
  return (
    <span aria-hidden="true" className="text-error">
      *
    </span>
  );
}

/**
 * One settings field (ui-design §設定面板, §元件與 design token「欄位標籤、必填星號、提示」):
 * the label with a required star (and, for the instructions, a 「?」 help
 * button), the control, the hint in the muted meta size below it, and last
 * what is wrong with the field.
 */
export function FieldFrame({
  htmlFor,
  labelId,
  label,
  required,
  hint,
  hintId,
  hintAsHelp = false,
  id,
  message,
  children,
}: FieldFrameProps) {
  const { t } = useTranslation("taskNew");
  const star = required ? <RequiredStar /> : null;

  return (
    <div className="flex flex-col gap-(--space-xs)">
      <div className="flex items-center gap-(--space-xs)">
        {htmlFor === null ? (
          <span id={labelId} className={LABEL_CLASSES}>
            {label}
            {star}
          </span>
        ) : (
          <Label id={labelId} htmlFor={htmlFor} className={`gap-0.5 ${LABEL_CLASSES}`}>
            {label}
            {star}
          </Label>
        )}
        {hintAsHelp && hint !== null ? (
          <Tooltip>
            <TooltipTrigger aria-label={t("labelConfig.help", { field: label })}>?</TooltipTrigger>
            <TooltipContent>{hint}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {children}
      {!hintAsHelp && hint !== null ? (
        <p id={hintId} className="text-(length:--text-meta) text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <FieldError id={errorIdOf(id)} testId={FIELD_ERROR_TEST_ID} show={message !== null}>
        {message ?? ""}
      </FieldError>
    </div>
  );
}
