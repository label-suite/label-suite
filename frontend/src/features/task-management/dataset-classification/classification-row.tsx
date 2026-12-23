import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/list-toolbar";
import { cn } from "@/lib/utils";

import type { PreviewCell } from "../task-new/dataset/record-views";
import type { FieldRole } from "../task-new/field-role";
import type { ClassificationColumn } from "./classification-files";
import type { ColumnProblem } from "./classification-problems";
import { COLUMN_KINDS, type ColumnKind } from "./classification-state";
import { useClassificationText, type ClassificationPlace } from "./use-classification-text";

/** A cell: part of a stacked block, a table cell from 640px of the table's own width. */
const CELL = "block px-(--space-md) @min-[640px]:table-cell @min-[640px]:py-(--space-sm) align-top";
/** The name of a value in a stacked block; the column header says it for screen readers. */
const BLOCK_LABEL =
  "mr-(--space-sm) text-(length:--text-label) text-muted-foreground @min-[640px]:hidden";

/** Props of {@link ClassificationRow}. */
export interface ClassificationRowProps {
  /** The column. */
  column: ClassificationColumn;
  /** The file's name, for a file that could not be read again. */
  fileName: string;
  /** Its kind; undefined while it is not classified. */
  kind: ColumnKind | undefined;
  /** Its role in the task. */
  role: FieldRole;
  /** What is wrong with it; null for nothing. */
  problem: ColumnProblem | null;
  /** Its values are being checked. */
  checking: boolean;
  /** Where the classification is shown. */
  place: ClassificationPlace;
  /** Classifies it. */
  onKindChange: (column: string, kind: ColumnKind) => void;
  /** Opens its whole first value; `opener` takes the focus back. */
  onViewContent: (column: string, opener: HTMLButtonElement) => void;
}

function isNested(column: ClassificationColumn): boolean {
  return column.type === "array" || column.type === "object";
}

/** The first value as text; null for a record without one. */
function firstText(cell: PreviewCell | null): string | null {
  if (cell === null) return null;
  if (cell.summary.kind === "text" && cell.summary.text.trim() === "") return null;
  return cell.truncated ? `${cell.raw}…` : cell.raw;
}

/** The column's first value, and 「看內容」 for an array or an object. */
function FirstValue({
  column,
  onViewContent,
}: Pick<ClassificationRowProps, "column" | "onViewContent">) {
  const { t } = useTranslation("taskNew");
  const text = firstText(column.first);
  return (
    <>
      <span aria-hidden="true" className={BLOCK_LABEL}>
        {t("classification.table.firstShort")}
      </span>
      <span
        data-testid="classification-first-value"
        className="line-clamp-3 [overflow-wrap:anywhere] text-muted-foreground"
      >
        {text ?? t("fieldPreview.types.empty")}
      </span>
      {text !== null && isNested(column) ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="-ml-2.5 text-primary"
          aria-label={t("classification.table.viewContentOf", { column: column.name })}
          onClick={(event) => {
            onViewContent(column.name, event.currentTarget);
          }}
        >
          {t("classification.table.viewContent")}
        </Button>
      ) : null}
    </>
  );
}

/** Props of {@link KindField}. */
type KindFieldProps = Omit<ClassificationRowProps, "onViewContent">;

/** The select with its reason, its hint and its error, which describe it. */
function KindField({
  column,
  fileName,
  kind,
  role,
  problem,
  checking,
  place,
  onKindChange,
}: KindFieldProps) {
  const { t } = useTranslation("taskNew");
  const text = useClassificationText(place);
  const id = useId();
  const hasRole = role !== "unused";
  const hints = [
    ...(hasRole && problem?.kind !== "role" ? [t("classification.hints.hasRole")] : []),
    ...(kind === "public" && isNested(column) ? [t("classification.hints.nested")] : []),
    ...(checking ? [t("classification.hints.checking")] : []),
  ];
  const describedBy = [
    ...hints.map((_, index) => `${id}-hint-${String(index)}`),
    ...(problem === null ? [] : [`${id}-error`]),
  ].join(" ");

  return (
    <div className="flex flex-col gap-(--space-xs)">
      <NativeSelect
        wrapperClassName="w-full"
        aria-label={t("classification.table.kindOf", { column: column.name })}
        aria-invalid={problem === null ? undefined : true}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        value={kind ?? ""}
        onChange={(event) => {
          const chosen = COLUMN_KINDS.find((value) => value === event.target.value);
          if (chosen !== undefined) onKindChange(column.name, chosen);
        }}
      >
        <option value="" disabled>
          {t("classification.kinds.none")}
        </option>
        {COLUMN_KINDS.map((value) => (
          <option key={value} value={value} disabled={hasRole && value !== "public"}>
            {t(`classification.kinds.${value}`)}
          </option>
        ))}
      </NativeSelect>
      {hints.map((hint, index) => (
        <span
          key={hint}
          id={`${id}-hint-${String(index)}`}
          className="text-(length:--text-label) text-muted-foreground"
        >
          {hint}
        </span>
      ))}
      <FieldError id={`${id}-error`} testId="classification-error" show={problem !== null}>
        {problem === null ? "" : text.problem(problem, fileName)}
      </FieldError>
    </div>
  );
}

/**
 * One column of the classification: its name and type, its first value, its
 * role (which cannot be changed here) and its kind. The roles are written out
 * because a row drawn as a block loses them.
 */
export function ClassificationRow({ onViewContent, ...field }: ClassificationRowProps) {
  const { t } = useTranslation("taskNew");
  const { column, kind, role } = field;
  return (
    <tr
      role="row"
      data-testid="classification-row"
      className={cn(
        "flex flex-col gap-(--space-xs) border-t border-border py-(--space-md) first:border-t-0 @min-[640px]:table-row @min-[640px]:first:border-t",
        kind === undefined && "bg-error-bg",
      )}
    >
      <th scope="row" role="rowheader" className={cn(CELL, "text-left font-normal")}>
        <span className="flex flex-wrap items-center gap-x-(--space-sm) gap-y-(--space-xs)">
          <span
            title={column.name}
            className="line-clamp-3 font-semibold [overflow-wrap:anywhere] text-foreground"
          >
            {column.name}
          </span>
          <Badge variant="neutral">{t(`fieldPreview.types.${column.type}`)}</Badge>
        </span>
      </th>
      <td role="cell" className={CELL}>
        <FirstValue column={column} onViewContent={onViewContent} />
      </td>
      <td role="cell" className={cn(CELL, "text-foreground")}>
        <span aria-hidden="true" className={BLOCK_LABEL}>
          {t("classification.table.role")}
        </span>
        {role === "unused" ? t("classification.roles.unused") : t(`fieldPreview.roles.${role}`)}
      </td>
      <td role="cell" className={CELL}>
        <KindField {...field} />
      </td>
    </tr>
  );
}
