import { useRef, type MouseEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import type {
  OutputTypeOption,
  ReviewListContentData,
  ReviewListUnitData,
} from "@/api/generated/label-suite.schemas";
import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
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
      className="text-(length:--text-label) leading-(--leading-body) text-muted-foreground"
    >
      {t("review.hidden")}
    </span>
  );
}

/** One block as tall as three lines of a tag. */
const RESULT_BAR = ["h-16 w-full rounded-md"];
/** Three lines of the distribution, 19px each with the space between them. */
const STATISTICS_BARS = ["my-0.5 h-3.75 w-full", "my-0.5 h-3.75 w-full", "my-0.5 h-3.75 w-3/5"];

/** What stands where the answers were too large for the page and are still being read (S238). */
function DeferredAnswer({ name, bars }: { name: "answer" | "stats"; bars: readonly string[] }) {
  const { t } = useTranslation("common");
  return (
    <div data-testid={`list-review-${name}-skeleton`} aria-busy="true">
      <span className="sr-only">{t("annotation.loading")}</span>
      {bars.map((bar, index) => (
        <Skeleton key={index} className={bar} />
      ))}
    </div>
  );
}

/**
 * 「標記結果」 and 「標記分布統計」. Without `review` the reviewer has to annotate
 * the item first, and both say when they will be there. Answers that are not
 * there yet are never written as answers that are missing.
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
  if (results === null || statistics === null) {
    return (
      <>
        <DataTableCell className={REVIEW_CELL}>
          <DeferredAnswer name="answer" bars={RESULT_BAR} />
        </DataTableCell>
        <DataTableCell className={REVIEW_CELL}>
          <DeferredAnswer name="stats" bars={STATISTICS_BARS} />
        </DataTableCell>
      </>
    );
  }
  return (
    <>
      <DataTableCell className={REVIEW_CELL}>
        <ResultTags results={results} statistics={statistics} />
      </DataTableCell>
      <DataTableCell className={REVIEW_CELL}>
        <Distribution statistics={statistics} outputTypes={outputTypes} />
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
        "border-b-0",
        // The lines inside an item are the cells', as in the prototype; the last row of an item has
        // none, because of two lines that meet the cell's is drawn and would hide the next item's.
        isGroupEnd ? null : "*:border-b *:border-muted",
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
