import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { NativeSelect } from "@/components/ui/list-toolbar";

import { fieldRoleValues, type FieldRole } from "../../../task-new/field-role";

/** Props of {@link FieldRoleList}. */
export interface FieldRoleListProps {
  /** The stored columns in the source file's order (`fieldOrder`). */
  order: readonly string[];
  /** Each column's role; an object's own keys have no reliable order. */
  roles: Readonly<Record<string, FieldRole>>;
  /** The id of the first role select, where a check moves focus. */
  firstSelectId: string;
  /** The message under the table, or null. */
  error: string | null;
  /** Sets a column's role. */
  onChange: (column: string, role: FieldRole) => void;
}

function isFieldRole(value: string): value is FieldRole {
  return fieldRoleValues.some((role) => role === value);
}

/**
 * The field role table of the basics editor (ui-design §元件樹 FieldRoleList;
 * W3, U3): one row per stored column with its name and a role select, and no
 * record, value or type badge, since the dataset is not on the platform. The
 * table scrolls in its own frame on a narrow screen.
 */
export function FieldRoleList({
  order,
  roles,
  firstSelectId,
  error,
  onChange,
}: FieldRoleListProps) {
  const { t } = useTranslation("taskNew");
  const { t: td } = useTranslation("taskDetail");
  const titleId = useId();
  const errorId = useId();

  return (
    <div className="flex min-w-0 flex-col gap-(--space-sm)">
      <h3 id={titleId} className="text-(length:--text-meta) font-semibold text-foreground">
        {t("fieldPreview.title")}
      </h3>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {td("settings.basic.fieldRolesNote")}
      </p>
      <DataTable
        labelledBy={titleId}
        className="min-w-0"
        containerClassName="rounded-md border border-border"
        aria-describedby={error === null ? undefined : errorId}
      >
        <DataTableHeader>
          <DataTableRow>
            <DataTableHead>{td("settings.basic.fieldColumn")}</DataTableHead>
            <DataTableHead>{td("settings.basic.fieldRole")}</DataTableHead>
          </DataTableRow>
        </DataTableHeader>
        <DataTableBody>
          {order.map((column, index) => (
            <DataTableRow key={column}>
              <DataTableCell className="font-mono">{column}</DataTableCell>
              <DataTableCell>
                <NativeSelect
                  id={index === 0 ? firstSelectId : undefined}
                  size="sm"
                  wrapperClassName="min-w-30"
                  aria-label={t("fieldPreview.roleLabel", { column })}
                  value={roles[column]}
                  onChange={(event) => {
                    if (isFieldRole(event.target.value)) onChange(column, event.target.value);
                  }}
                >
                  {fieldRoleValues.map((value) => (
                    <option key={value} value={value}>
                      {t(`fieldPreview.roles.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              </DataTableCell>
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>
      {error === null ? null : (
        <FieldError id={errorId} testId="field-roles-error" show>
          {error}
        </FieldError>
      )}
    </div>
  );
}
