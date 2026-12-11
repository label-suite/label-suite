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
import { isPlainObject, type DatasetRecord } from "../dataset/record-source";
import { fieldRoleValues, roleOf, type FieldRole, type FieldRoles } from "../field-role";
import { FieldRoleNote } from "./field-role-note";

/** How many records the table shows. */
const PREVIEW_ROWS = 2;
/** How much of a raw value the hover title keeps. */
const TITLE_MAX = 600;
/** How many keys an object's summary names. */
const SUMMARY_KEYS = 3;

/** Props of {@link FieldPreviewTable}. */
export interface FieldPreviewTableProps {
  /** The merged records under the current source. */
  records: readonly DatasetRecord[];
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
}

function isFieldRole(value: string): value is FieldRole {
  return fieldRoleValues.some((role) => role === value);
}

function rawText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * The table (ui-design §欄位預覽區 表格): one column per key, its header the
 * raw key, a type badge, the role select named 「角色：{欄名}」 and the role
 * feedback; the first two records below. A column not yet assigned is muted.
 */
export function FieldPreviewTable(props: FieldPreviewTableProps) {
  const { records, profile, roles, showFeedback, onRoleChange, labelledBy } = props;
  const { t } = useTranslation("taskNew");

  const summary = (value: unknown): string => {
    if (value === undefined || value === null) return "";
    if (Array.isArray(value)) return t("fieldPreview.cell.array", { n: value.length });
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      return `{${keys.slice(0, SUMMARY_KEYS).join(", ")}${keys.length > SUMMARY_KEYS ? ", …" : ""}}`;
    }
    return typeof value === "string" ? value : JSON.stringify(value);
  };

  return (
    <DataTable labelledBy={labelledBy} className="min-w-0">
      <DataTableHeader>
        <DataTableRow>
          {profile.columns.map((column) => {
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
                    size="sm"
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
        {records.slice(0, PREVIEW_ROWS).map((record, index) => (
          // The records have no key of their own; the row order never changes.
          <DataTableRow key={index}>
            {profile.columns.map((column) => {
              const value = record[column];
              return (
                <DataTableCell
                  key={column}
                  muted={roleOf(roles, column) === "unused"}
                  title={value === undefined ? undefined : rawText(value).slice(0, TITLE_MAX)}
                  className="max-w-60 truncate"
                >
                  {summary(value)}
                </DataTableCell>
              );
            })}
          </DataTableRow>
        ))}
      </DataTableBody>
    </DataTable>
  );
}
