import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskReviewAssignmentsData } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";

const COLUMNS = ["reviewer", "assigned", "pending", "completed"] as const;
const TABLE =
  "min-w-90 whitespace-normal md:min-w-160 md:whitespace-nowrap [&_td]:px-(--space-md) [&_th]:px-(--space-md)";
const META = "text-(length:--text-meta) text-muted-foreground";

/** Props of {@link ReviewAssignmentPanel}. */
export interface ReviewAssignmentPanelProps {
  /** Review assignment, from the same read as the member list. */
  assignments: TaskReviewAssignmentsData;
}

/**
 * 「審核指派」 (ui-design §元件樹 ReviewAssignmentPanel, E3, W8; spec task-members
 * 「審核指派區塊恆為唯讀」): read only. The title and the note on the left and
 * 「未指派 N 筆」 on the right (below the title under 768px); one row per
 * active reviewer with 已指派, 待審 and 已完成, an arbiter tagged 「仲裁」, or
 * one row saying there is none; then the dispute pool and the final
 * exception pool. No button anywhere; the numbers are the ones the list uses.
 */
export function ReviewAssignmentPanel({ assignments }: ReviewAssignmentPanelProps) {
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  const name = (entry: TaskReviewAssignmentsData["reviewers"][number]) =>
    entry.name ?? t("members.list.deletedUser", { code: entry.deletedCode ?? "" });

  return (
    <Card
      role="region"
      aria-labelledby={titleId}
      className="min-w-0 gap-(--space-md) px-(--space-lg)"
    >
      <div className="flex flex-col gap-(--space-sm) md:flex-row md:items-start md:justify-between md:gap-(--space-md)">
        <div className="flex min-w-0 flex-col gap-(--space-xs)">
          <h2 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
            {t("members.review.title")}
          </h2>
          <p className={META}>{t("members.review.note")}</p>
        </div>
        <p className={`shrink-0 ${META}`}>
          {t("members.review.unassigned", { count: assignments.unassignedReviews })}
        </p>
      </div>
      <DataTable
        label={t("members.review.tableLabel")}
        className={TABLE}
        containerClassName="rounded-md border border-border"
      >
        <DataTableHeader>
          <DataTableRow>
            {COLUMNS.map((column) => (
              <DataTableHead key={column}>{t(`members.review.columns.${column}`)}</DataTableHead>
            ))}
          </DataTableRow>
        </DataTableHeader>
        <DataTableBody>
          {assignments.reviewers.length === 0 ? (
            <DataTableRow>
              <DataTableCell colSpan={COLUMNS.length} muted>
                {t("members.review.empty")}
              </DataTableCell>
            </DataTableRow>
          ) : (
            assignments.reviewers.map((entry) => (
              <DataTableRow key={entry.membershipId}>
                <DataTableCell className="font-semibold">
                  <span className="inline-flex flex-wrap items-center gap-(--space-sm)">
                    {name(entry)}
                    {entry.arbiter ? (
                      <Badge variant="role">{t("members.review.arbiter")}</Badge>
                    ) : null}
                  </span>
                </DataTableCell>
                <DataTableCell>{entry.assigned}</DataTableCell>
                <DataTableCell>{entry.pending}</DataTableCell>
                <DataTableCell>{entry.completed}</DataTableCell>
              </DataTableRow>
            ))
          )}
        </DataTableBody>
      </DataTable>
      <div
        className={`flex flex-col gap-(--space-sm) border-t border-border pt-(--space-sm) ${META}`}
      >
        <p>{t("members.review.disputes", { count: assignments.disputesPending })}</p>
        <p>{t("members.review.exceptions", { count: assignments.exceptionsPending })}</p>
      </div>
    </Card>
  );
}
