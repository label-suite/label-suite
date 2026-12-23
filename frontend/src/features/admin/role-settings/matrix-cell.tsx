import { useId } from "react";
import { useTranslation } from "react-i18next";

import { DataTableCell } from "@/components/ui/data-table";
import { cn } from "@/lib/utils";

import { FixedLock } from "./fixed-lock";

/** Props of {@link MatrixCell}. */
export interface MatrixCellProps {
  /** The checkbox's accessible name: 「角色 × 說明」. */
  label: string;
  /** Which layer the column belongs to; sets the tint and the checkbox colour. */
  layer: "system" | "task";
  /** The value on screen (the draft while editing). */
  allowed: boolean;
  /** A fixed cell: always disabled, with a lock. */
  fixed: boolean;
  /** The fixed cell sits in the 系統管理 section, which has the primary tint. */
  adminSection: boolean;
  /** The checkbox can be changed now (edit mode, not saving, not fixed). */
  editable: boolean;
  /** The last save named this cell as invalid. */
  invalid: boolean;
  /** Draw 「（唯讀）」 under the checkbox. */
  readOnly: boolean;
  /** The column is the last one: no right border. */
  last: boolean;
  /** The column ends the system role group: a thicker right border. */
  groupEnd: boolean;
  /** Called with the new value when the checkbox is changed. */
  onChange: (allowed: boolean) => void;
}

/**
 * One applicable cell of the table (role-settings ui-design §元件樹 MatrixCell):
 * a native checkbox named 「角色 × 說明」 (prototype `updateCheckboxLabels()`),
 * a lock on a fixed cell, 「（唯讀）」 when the role's view is on and edit off,
 * and, after a refused save, the error outline with 「這一格的設定不合法」 that
 * the checkbox points at through `aria-describedby` (spec 06-02 §儲存成功與失敗的回饋
 * 第 8 條). Disabled is the native attribute in view mode and on fixed cells.
 */
export function MatrixCell(props: MatrixCellProps) {
  const { t } = useTranslation("admin");
  const messageId = useId();
  const { fixed, invalid, layer } = props;

  return (
    <DataTableCell
      data-invalid={invalid ? "true" : undefined}
      className={cn(
        "border-r border-border p-(--space-sm) text-center xl:min-w-22.5",
        "max-xl:px-(--space-xs)",
        layer === "system" ? "bg-ring/2.5" : "bg-task-role/2.5",
        fixed && (props.adminSection ? "bg-accent" : "bg-surface-subtle"),
        props.groupEnd && "border-r-2",
        props.last && "border-r-0",
        invalid && "bg-error-bg outline-2 -outline-offset-3 outline-error",
      )}
    >
      <span className="inline-flex items-center justify-center gap-0.75">
        <input
          type="checkbox"
          aria-label={props.label}
          checked={props.allowed}
          disabled={fixed || !props.editable}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? messageId : undefined}
          onChange={(event) => {
            props.onChange(event.target.checked);
          }}
          className={cn(
            "size-4 cursor-pointer rounded-sm disabled:cursor-not-allowed dark:scheme-dark",
            layer === "system" ? "accent-icon-accent" : "accent-task-role",
          )}
        />
        {fixed ? <FixedLock allowed={props.allowed} /> : null}
      </span>
      {props.readOnly ? (
        <span className="mt-0.5 block text-(length:--text-label) text-muted-foreground xl:whitespace-nowrap">
          {t("roleSettings.matrix.readOnly")}
        </span>
      ) : null}
      {invalid ? (
        <span
          id={messageId}
          className="mt-0.5 block text-(length:--text-label) leading-snug text-error"
        >
          {t("roleSettings.matrix.invalid")}
        </span>
      ) : null}
    </DataTableCell>
  );
}
