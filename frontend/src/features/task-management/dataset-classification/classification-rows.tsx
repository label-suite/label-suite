import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { roleOf, type FieldRoles } from "../task-new/field-role";
import type { ClassificationFile } from "./classification-files";
import type { FileCheck } from "./classification-problems";
import { ClassificationRow, type ClassificationRowProps } from "./classification-row";
import type { ColumnKind } from "./classification-state";

/** Props of {@link ClassificationRows}. */
export interface ClassificationRowsProps extends Pick<
  ClassificationRowProps,
  "place" | "onKindChange" | "onViewContent"
> {
  /** The shown file. */
  file: ClassificationFile;
  /** Its result. */
  check: FileCheck;
  /** Its kinds, by column. */
  kinds: ReadonlyMap<string, ColumnKind>;
  /** The columns' roles from the basics. */
  roles: FieldRoles;
}

const HEAD =
  "px-(--space-md) py-(--space-sm) text-left text-(length:--text-label) font-semibold text-muted-foreground";

/**
 * Every first-level column of a file with its kind (ui-design §版面與控制項對照
 * 「分類表」): four columns from 640px of the table's own width, one block per
 * column below that, so the select is never squeezed. All of a thousand
 * columns are on the page, for the browser's own search to find them.
 */
export function ClassificationRows({
  file,
  check,
  kinds,
  roles,
  place,
  onKindChange,
  onViewContent,
}: ClassificationRowsProps) {
  const { t } = useTranslation("taskNew");
  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-card">
      <table
        role="table"
        aria-label={t("classification.table.label", { name: file.name })}
        className="block w-full table-fixed border-collapse text-(length:--text-meta) @min-[640px]:table"
      >
        <thead
          role="rowgroup"
          className="sr-only @min-[640px]:not-sr-only @min-[640px]:table-header-group @min-[640px]:bg-surface-subtle"
        >
          <tr role="row">
            <th scope="col" role="columnheader" className={cn(HEAD, "w-[21%]")}>
              {t("classification.table.column")}
            </th>
            <th scope="col" role="columnheader" className={HEAD}>
              {t("classification.table.first")}
            </th>
            <th scope="col" role="columnheader" className={cn(HEAD, "w-[17%]")}>
              {t(
                place === "wizard"
                  ? "classification.table.roleFromBasics"
                  : "classification.table.role",
              )}
            </th>
            <th scope="col" role="columnheader" className={cn(HEAD, "w-[28%]")}>
              {t("classification.table.kind")}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block @min-[640px]:table-row-group">
          {file.columns.map((column) => (
            <ClassificationRow
              key={column.name}
              column={column}
              fileName={file.name}
              kind={kinds.get(column.name)}
              role={roleOf(roles, column.name)}
              problem={check.columns.get(column.name) ?? null}
              checking={check.checking.has(column.name)}
              place={place}
              onKindChange={onKindChange}
              onViewContent={onViewContent}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
