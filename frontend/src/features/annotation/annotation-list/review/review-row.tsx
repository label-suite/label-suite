import { useRef, type MouseEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import type {
  OutputTypeOption,
  ReviewListContentData,
  ReviewListUnitData,
} from "@/api/generated/label-suite.schemas";
import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

import { annotatorName } from "../../annotation-workspace/review/unit-name";
import { LastActivity } from "../../last-activity";
import { isSelectingText } from "../selecting-text";
import { SummaryCell } from "../summary-cell";
import { Distribution } from "./distribution";
import { LeadTime } from "./lead-time";
import { ResultTags } from "./result-tags";
import { ReviewAction } from "./review-action";
import { REVIEW_CELL } from "./review-columns";
import { ReviewStatePill } from "./review-state-pill";

/** Props of {@link ReviewRows}. */
export interface ReviewRowsProps {
  /** The units of the page; those of one item stand together. */
  units: readonly ReviewListUnitData[];
  /** What the address says; the link into the workspace carries its view. */
  address: TaskAddress;
  /** What the task's output types are called. */
  outputTypes: readonly OutputTypeOption[];
}

/** The page's rows, with a line above every item but the first, whose line is the head's. */
export function ReviewRows({ units, address, outputTypes }: ReviewRowsProps) {
  return units.map((unit, index) => {
    const item = unit.datasetItemId;
    return (
      <ReviewRow
        key={unit.unitId}
        unit={unit}
        address={address}
        outputTypes={outputTypes}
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
  /** What the task's output types are called. */
  outputTypes: readonly OutputTypeOption[];
  /** The first row of the page. */
  isFirst: boolean;
  /** The first row of its item on this page. */
  isGroupStart: boolean;
  /** The last row of its item on this page. */
  isGroupEnd: boolean;
}

/** Props of {@link AnswerCells}. */
interface AnswerCellsProps extends Pick<ReviewRowProps, "outputTypes"> {
  /** What the reviewer may see of the answers. */
  review: ReviewListContentData | null;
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
 * 「標記結果」 and 「標記分布統計」. Without `review` the reviewer has to annotate
 * the item first, and both say when they will be there.
 */
function AnswerCells({ review, outputTypes }: AnswerCellsProps) {
  if (review === null) {
    return (
      <>
        <DataTableCell className={REVIEW_CELL}>
          <HiddenAnswer />
        </DataTableCell>
        <DataTableCell className={REVIEW_CELL}>
          <HiddenAnswer />
        </DataTableCell>
      </>
    );
  }
  const { results, statistics } = review;
  const isThere = results !== null && statistics !== null;
  return (
    <>
      <DataTableCell className={REVIEW_CELL}>
        {isThere ? <ResultTags results={results} statistics={statistics} /> : null}
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        {isThere ? <Distribution statistics={statistics} outputTypes={outputTypes} /> : null}
      </DataTableCell>
    </>
  );
}

/** What a click on the row does: it opens the unit, or leaves the focus on the blocked button. */
function useRowClick(
  href: string,
  blocked: RefObject<HTMLButtonElement | null> | null,
): (event: MouseEvent) => void {
  const navigate = useNavigate();
  return ({ target }) => {
    // A link or a button in the row handles its own click.
    if (target instanceof Element && target.closest("a, button") !== null) return;
    if (isSelectingText()) return;
    if (blocked === null) void navigate(href);
    else blocked.current?.focus();
  };
}

/**
 * One review unit: an item and one annotator's work on it (reviewer-list-rows
 * ui-design §九欄, §操作與焦點). A click anywhere on the row is a click on its
 * button. While the reviewer has not submitted his own annotation of the item
 * (`review` is null) the answers are not in the page at all, and the click
 * leaves the focus on the button, whose reason is then read.
 */
function ReviewRow({
  unit,
  address,
  outputTypes,
  isFirst,
  isGroupStart,
  isGroupEnd,
}: ReviewRowProps) {
  const { t } = useTranslation("annotationWorkspace");
  const blocked = useRef<HTMLButtonElement>(null);
  const { annotator, review, sampleId } = unit;
  const name = annotatorName(annotator, t);
  const href = workspaceHref(
    { ...address, annotatorId: annotator.annotatorId },
    unit.datasetItemId,
  );

  const open = useRowClick(href, review === null ? blocked : null);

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
      <AnswerCells review={review} outputTypes={outputTypes} />
      <DataTableCell className={REVIEW_CELL}>
        <LastActivity action={unit.lastAction} at={unit.lastActivityAt}>
          {review === null || review.totalTime === null ? null : (
            <LeadTime total={review.totalTime} />
          )}
        </LastActivity>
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
