import { useRef, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import type { ReviewListUnitData } from "@/api/generated/label-suite.schemas";
import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

import { annotatorName } from "../../annotation-workspace/review/unit-name";
import { LastActivity } from "../../last-activity";
import { isSelectingText } from "../selecting-text";
import { SummaryCell } from "../summary-cell";
import { ReviewAction } from "./review-action";
import { REVIEW_CELL } from "./review-columns";
import { ReviewStatePill } from "./review-state-pill";

/** Props of {@link ReviewRows}. */
export interface ReviewRowsProps {
  /** The units of the page; those of one item stand together. */
  units: readonly ReviewListUnitData[];
  /** What the address says; the link into the workspace carries its view. */
  address: TaskAddress;
}

/** The page's rows, with a line above every item but the first, whose line is the head's. */
export function ReviewRows({ units, address }: ReviewRowsProps) {
  return units.map((unit, index) => {
    const item = unit.datasetItemId;
    return (
      <ReviewRow
        key={unit.unitId}
        unit={unit}
        address={address}
        isFirst={index === 0}
        isGroupStart={units[index - 1]?.datasetItemId !== item}
        isGroupEnd={units[index + 1]?.datasetItemId !== item}
      />
    );
  });
}

/** Props of {@link ReviewRow}. */
interface ReviewRowProps {
  /** The row's unit. */
  unit: ReviewListUnitData;
  /** What the address says. */
  address: TaskAddress;
  /** The first row of the page. */
  isFirst: boolean;
  /** The first row of its item on this page. */
  isGroupStart: boolean;
  /** The last row of its item on this page. */
  isGroupEnd: boolean;
}

/** What stands where the answers are not given (spec 04-01 第 91 條): never 「（無）」, which is an answer. */
function HiddenAnswer() {
  const { t } = useTranslation("annotationList");
  return (
    <span
      data-testid="list-own-pending-hidden"
      className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
    >
      {t("review.hidden")}
    </span>
  );
}

/**
 * One review unit: an item and one annotator's work on it (reviewer-list-rows
 * ui-design §九欄, §操作與焦點). A click anywhere on the row is a click on its
 * button. While the reviewer has not submitted his own annotation of the item
 * (`review` is null) the answers are not in the page at all, and the click
 * leaves the focus on the button, whose reason is then read.
 */
function ReviewRow({ unit, address, isFirst, isGroupStart, isGroupEnd }: ReviewRowProps) {
  const { t } = useTranslation("annotationWorkspace");
  const navigate = useNavigate();
  const blocked = useRef<HTMLButtonElement>(null);
  const { annotator, review, sampleId } = unit;
  const name = annotatorName(annotator, t);
  const href = workspaceHref(
    { ...address, annotatorId: annotator.annotatorId },
    unit.datasetItemId,
  );

  const open = (event: MouseEvent) => {
    // A link or a button in the row handles its own click.
    if (event.target instanceof Element && event.target.closest("a, button") !== null) return;
    if (isSelectingText()) return;
    if (review === null) blocked.current?.focus();
    else void navigate(href);
  };

  return (
    <DataTableRow
      data-testid="ws-sample-item"
      data-group-start={isGroupStart}
      data-own-pending={review === null ? true : undefined}
      className={cn(
        review === null ? "cursor-default" : "cursor-pointer",
        isGroupStart && !isFirst ? "border-t border-t-border" : null,
        // Two lines that meet are drawn as the upper one, so the next item's line stands alone.
        isGroupEnd ? "border-b-0" : null,
      )}
      onClick={open}
    >
      <DataTableCell
        data-testid="list-review-id"
        data-repeated={isGroupStart ? undefined : true}
        className={cn(
          REVIEW_CELL,
          "[overflow-wrap:anywhere]",
          isGroupStart ? null : "font-normal text-muted-foreground",
        )}
      >
        {sampleId}
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        <span
          data-testid="list-review-annotator"
          className="text-(length:--text-meta) font-semibold [overflow-wrap:anywhere]"
        >
          {name}
        </span>
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        <ReviewStatePill state={unit.state} />
      </DataTableCell>
      <DataTableCell className={cn(REVIEW_CELL, "whitespace-nowrap")}>
        {formatLocalDateTime(unit.submittedAt)}
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        {/* 160px with the cell's padding. */}
        <SummaryCell id={sampleId} text={unit.summary} minWidthClassName="min-w-36" />
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        {review === null ? <HiddenAnswer /> : null}
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        {review === null ? <HiddenAnswer /> : null}
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        <LastActivity action={unit.lastAction} at={unit.lastActivityAt} />
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        <ReviewAction
          action={unit.action}
          names={{ id: sampleId, name }}
          href={href}
          isBlocked={review === null}
          blockedRef={blocked}
        />
      </DataTableCell>
    </DataTableRow>
  );
}
