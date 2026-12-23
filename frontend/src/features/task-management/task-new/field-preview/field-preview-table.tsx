import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { NativeSelect } from "@/components/ui/list-toolbar";

import type { DatasetProfile } from "../dataset/field-profile";
import type { PreviewCell, TableRow } from "../dataset/record-views";
import { fieldRoleValues, roleOf, type FieldRole, type FieldRoles } from "../field-role";
import { FieldRoleNote } from "./field-role-note";

/** Props of {@link FieldPreviewTable}. */
export interface FieldPreviewTableProps {
  /** The Worker's bounded view of the first two records under the current source. */
  rows: readonly TableRow[];
  /** Their profile. */
  profile: DatasetProfile;
  /** The current source's roles. */
  roles: FieldRoles;
  /** The role feedback may show (no file is reading, Q18). */
  showFeedback: boolean;
  /** Sets a column's role. */
  onRoleChange: (column: string, role: FieldRole) => void;
  /** The id of the heading that names the table. */
  labelledBy: string;
  /** The first role select's id, for a page that moves focus to it. */
  firstRoleId?: string;
}

function isFieldRole(value: string): value is FieldRole {
  return fieldRoleValues.some((role) => role === value);
}

/** Writes a cell in one line: an array by its length, anything else as its text. */
function useCellSummary(): (cell: PreviewCell) => string {
  const { t } = useTranslation("taskNew");
  return ({ summary }) =>
    summary.kind === "array" ? t("fieldPreview.cell.array", { n: summary.length }) : summary.text;
}

/**
 * The table (ui-design §欄位預覽區 表格): one column per key, its header the
 * raw key, a type badge, the role select named 「角色：{欄名}」 and the role
 * feedback; the first two records below. A column not yet assigned is muted.
 * A cell's hover shows its raw JSON up to 600 characters; a longer one is cut
 * with 「…」 and 「完整內容請開預覽」 (clarification Q20, an implementation
 * limit), the whole record being in the single-file preview.
 */
export function FieldPreviewTable(props: FieldPreviewTableProps) {
  const { rows, profile, roles, showFeedback, onRoleChange, labelledBy } = props;
  const { t } = useTranslation("taskNew");
  const summary = useCellSummary();

  return (
    <DataTable
      labelledBy={labelledBy}
      data-testid="field-preview-table"
      className="min-w-0"
      containerClassName="rounded-md border border-border bg-card"
    >
      <DataTableHeader>
        <DataTableRow>
          {profile.columns.map((column, index) => {
            const field = profile.fields.get(column);
            const role = roleOf(roles, column);
            return (
              <DataTableHead key={column} className="align-top normal-case">
                <span className="block font-mono text-foreground">{column}</span>
                <div className="mt-(--space-xs) flex flex-col gap-(--space-xs) font-normal tracking-normal">
                  <Badge variant="neutral">
                    {t(`fieldPreview.types.${field?.type ?? "empty"}`)}
                  </Badge>
                  <NativeSelect
                    id={index === 0 ? props.firstRoleId : undefined}
                    size="sm"
                    // The prototype's 120 px: a narrow screen scrolls the table
                    // instead of squeezing the select to a dash.
                    wrapperClassName="min-w-30"
                    aria-label={t("fieldPreview.roleLabel", { column })}
                    value={role}
                    onChange={(event) => {
                      if (isFieldRole(event.target.value)) onRoleChange(column, event.target.value);
                    }}
                  >
                    {fieldRoleValues.map((value) => (
                      <option key={value} value={value}>
                        {t(`fieldPreview.roles.${value}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  {showFeedback && field !== undefined ? (
                    <FieldRoleNote role={role} profile={field} total={profile.total} />
                  ) : null}
                </div>
              </DataTableHead>
            );
          })}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {rows.map((row, index) => {
          const cells = new Map(row);
          return (
            // The records have no key of their own; the row order never changes.
            <DataTableRow key={index}>
              {profile.columns.map((column) => {
                const cell = cells.get(column);
                return (
                  <DataTableCell
                    key={column}
                    muted={roleOf(roles, column) === "unused"}
                    title={
                      cell === undefined
                        ? undefined
                        : cell.truncated
                          ? `${cell.raw}…\n${t("fieldPreview.cell.fullInPreview")}`
                          : cell.raw
                    }
                    className="max-w-60 truncate"
                  >
                    {cell === undefined ? "" : summary(cell)}
                  </DataTableCell>
                );
              })}
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}
