import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import type { AnnotationItemData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";

import { LastActivity } from "../last-activity";
import { ANNOTATOR_LAYOUT, CELL, type TableLayout } from "./annotation-columns";
import { CompletionStatusPill } from "./completion-status-pill";
import { isSelectingText } from "./selecting-text";
import { SummaryCell } from "./summary-cell";

/** Props of {@link AnnotationTable}. */
export interface AnnotationTableProps {
  /** New rows are on the way: the old rows stay and the table reports `aria-busy`. */
  busy: boolean;
  /** The columns; the annotator's when left out. */
  layout?: TableLayout;
  /** The body rows. */
  children: ReactNode;
}

/** The table with its headers always drawn, so every state keeps them. */
export function AnnotationTable({
  busy,
  layout = ANNOTATOR_LAYOUT,
  children,
}: AnnotationTableProps) {
  const { t } = useTranslation("annotationList");

  return (
    <DataTable
      label={t("table.label")}
      busy={busy}
      // Positioned: a word only for a screen reader is absolute, and would widen the page otherwise.
      containerClassName="@container relative"
      className={`table-fixed ${layout.minWidth}`}
    >
      <DataTableHeader>
        <DataTableRow>
          {layout.columns.map(({ key, head, className }) => (
            <DataTableHead key={key} className={`bg-surface-subtle ${className}`}>
              {t(head)}
            </DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>{children}</DataTableBody>
    </DataTable>
  );
}

/** Props of {@link AnnotationRow}. */
export interface AnnotationRowProps {
  /** The row's item. */
  item: AnnotationItemData;
  /** What the address says; the link into the workspace carries its view. */
  address: TaskAddress;
}

/**
 * One item (spec 04-01 §標記員視圖的清單): the id as shown, the state in words,
 * when it was submitted to the minute (blank when it was not), the summary, the
 * person's own last action with its time, and 「編輯」.
 * The whole row takes a mouse click and goes where 「編輯」 goes; the row is no
 * Tab stop, the keyboard uses 「編輯」. The id is the backend's `sampleId`; the
 * link carries the platform's item id, a different thing that only looks alike.
 */
export function AnnotationRow({ item, address }: AnnotationRowProps) {
  const { t } = useTranslation("annotationList");
  const navigate = useNavigate();
  const href = workspaceHref(address, item.datasetItemId);

  return (
    <DataTableRow
      className="group cursor-pointer"
      onClick={(event) => {
        // A link or a button in the row handles its own click.
        if (event.target instanceof Element && event.target.closest("a, button") !== null) return;
        if (isSelectingText()) return;
        void navigate(href);
      }}
    >
      <DataTableCell className={`${CELL} break-all whitespace-normal`}>
        {item.sampleId}
      </DataTableCell>
      <DataTableCell className={CELL}>
        <CompletionStatusPill status={item.status} />
      </DataTableCell>
      <DataTableCell className={CELL}>
        {item.submittedAt === null ? null : formatLocalDateTime(item.submittedAt)}
      </DataTableCell>
      <DataTableCell className={CELL}>
        <SummaryCell id={item.sampleId} text={item.summary} />
      </DataTableCell>
      {/* As tall as its two lines, so that a row without an action is as tall as the others. */}
      <DataTableCell className={`${CELL} h-19`}>
        <LastActivity action={item.lastAction} at={item.lastActivityAt} />
      </DataTableCell>
      <DataTableCell className={CELL}>
        <Button asChild variant="default" size="xs">
          <Link to={href} aria-label={t("table.editName", { id: item.sampleId })}>
            {t("table.edit")}
          </Link>
        </Button>
      </DataTableCell>
    </DataTableRow>
  );
}
