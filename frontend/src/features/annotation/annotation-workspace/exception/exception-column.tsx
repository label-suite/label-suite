import { useId, useMemo, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ExceptionItemData } from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { POSITION_MARK } from "../dimensions";
import { ListColumn } from "../list-column";
import { countText } from "../numbers";
import { AnswerEntry } from "../review/answer-text";
import { annotatorName, baseName } from "../review/unit-name";
import {
  SampleColumnSkeleton,
  SampleRowSkeletons,
  SKELETON_EDGE_ROWS,
} from "../sample-column-skeleton";
import { useRowList } from "../use-row-list";
import type { ExceptionQueueState, ExceptionRows } from "./exception-model";

type Group = [ExceptionItemData, ...ExceptionItemData[]];

/** The rows by their item of the dataset: those of one stand together. */
function groupsOf(rows: readonly ExceptionItemData[]): Group[] {
  const groups: Group[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.[0].datasetItemId === row.datasetItemId) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

/**
 * A row stands for an item the page has not read, so what a mark says are its
 * own words and its place alone.
 */
const UNREAD: AnswerItem = {
  ...{ texts: [], places: "text", inputs: [], turns: null, evidence: [] },
  ...{ names: [], placeNames: [], missing: [] },
};

/** The number of a row, in a round mark. */
function PlaceMark({ row, isCurrent }: Pick<ExceptionRowProps, "row" | "isCurrent">) {
  const position = countText(row.position);
  return (
    <span
      aria-hidden="true"
      data-testid="ws-sample-position"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border text-(length:--text-label) font-bold",
        POSITION_MARK[position.length > 2 ? "wide" : "round"],
        isCurrent
          ? "border-ring bg-ring text-card"
          : "border-border bg-background text-muted-foreground",
        row.isBlocked && "opacity-50",
      )}
    >
      {position}
    </span>
  );
}

/** Props of {@link ExceptionRow}. */
interface ExceptionRowProps {
  row: ExceptionItemData;
  /** Its output type; undefined when the task does not have it any more. */
  output: OutputType | undefined;
  isCurrent: boolean;
  /** The list's one stop of the Tab key. */
  isTabStop: boolean;
  onPick: (exceptionId: string) => void;
  /** The button, for the list that moves the focus and scrolls. */
  ref: Ref<HTMLButtonElement>;
}

/**
 * One exception: its place, whose work it is, which item it is, its output type
 * and that it waits. One of an item he has to annotate first is there and says
 * so, says nothing of the item, and a press does nothing.
 */
function ExceptionRow({ row, output, isCurrent, isTabStop, onPick, ref }: ExceptionRowProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { exceptionId, annotator, item, isBlocked } = row;
  const who = annotatorName(annotator, t);
  const id = useId();
  const [ofWhom, ofType, which, waits, why] = ["who", "type", "which", "waits", "why"].map(
    (part) => `${id}-${part}`,
  );
  const isNamed = item !== null && !("text" in item) && output !== undefined;
  return (
    <button
      ref={ref}
      type="button"
      data-testid="ws-exception-queue-item"
      // Read out in this order, each apart from the next.
      aria-labelledby={[ofWhom, ofType, isNamed && which, waits, isBlocked && why]
        .filter(Boolean)
        .join(" ")}
      aria-current={isCurrent ? "true" : undefined}
      aria-disabled={isBlocked ? true : undefined}
      tabIndex={isTabStop ? 0 : -1}
      onClick={() => {
        if (!isBlocked && !isCurrent) onPick(exceptionId);
      }}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-(--radius-md) border border-transparent px-3 py-2.5 text-left text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
        isBlocked ? "cursor-not-allowed" : "cursor-pointer hover:bg-background",
        isCurrent &&
          "border-[color-mix(in_srgb,var(--ring)_20%,transparent)] bg-accent hover:bg-accent",
      )}
    >
      <PlaceMark {...{ row, isCurrent }} />
      <span className="min-w-0 flex-1 text-(length:--text-label)">
        <span id={ofWhom} className="flex min-w-0 items-center gap-(--space-xs) font-semibold">
          <span data-testid="ws-unit-annotator" title={who} className="truncate">
            {baseName(annotator, t)}
          </span>
          {annotator.code === null ? null : (
            <span className="shrink-0">{`#${annotator.code}`}</span>
          )}
        </span>
        {isNamed ? (
          <span
            id={which}
            data-testid="ws-exception-queue-entry"
            className="mt-0.5 block [overflow-wrap:anywhere]"
          >
            <AnswerEntry output={output} item={UNREAD} value={item} />
          </span>
        ) : null}
        <span className="mt-[3px] flex flex-wrap items-baseline justify-between gap-x-(--space-sm) font-semibold tracking-wide uppercase">
          <span
            id={ofType}
            data-testid="ws-exception-queue-output"
            className="min-w-0 [overflow-wrap:anywhere]"
          >
            {output?.name ?? row.outputType}
          </span>
          <span id={waits} data-testid="ws-exception-queue-status" className="text-warning">
            {t("exception.list.waiting")}
          </span>
        </span>
        {isBlocked ? (
          <span id={why} className="mt-0.5 block leading-normal text-muted-foreground">
            {t("exception.ownFirst")}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** What the rows need besides their data. */
interface ExceptionLinks {
  /** The exception in the address. */
  current: string;
  /** The task's output types with their names in the language of now. */
  outputTypes: readonly OutputType[];
  /** Moves to an exception without leaving the page. */
  onPick: (exceptionId: string) => void;
}

/** Props of {@link ExceptionGroup}. */
interface ExceptionGroupProps extends ExceptionLinks {
  /** The loaded exceptions of one item, in order. */
  rows: Readonly<Group>;
  tabStop: string | undefined;
  rowRef: (exceptionId: string) => Ref<HTMLButtonElement>;
}

/** The exceptions of one item of the dataset under what it is called, how many there are and its summary. */
function ExceptionGroup({
  rows,
  current,
  tabStop,
  outputTypes,
  onPick,
  rowRef,
}: ExceptionGroupProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { sampleId, summary, itemExceptionCount } = rows[0];
  const count = t(itemExceptionCount === 1 ? "exception.list.groupOne" : "exception.list.group", {
    n: countText(itemExceptionCount),
  });
  return (
    <div
      role="group"
      aria-label={t("exception.list.groupName", { sample: sampleId, count })}
      className="border-border pb-(--space-sm) not-first:border-t not-first:pt-(--space-sm)"
    >
      <div className="px-3 pt-0.5 pb-1.5 text-(length:--text-label) text-muted-foreground">
        <div className="flex min-w-0 items-baseline justify-between gap-(--space-sm)">
          <span
            data-testid="ws-exception-sample-group-id"
            title={sampleId}
            className="truncate font-bold text-foreground"
          >
            {sampleId}
          </span>
          <span data-testid="ws-exception-sample-group-count" className="shrink-0">
            {count}
          </span>
        </div>
        {summary === null ? null : (
          <p
            data-testid="ws-exception-sample-group-snippet"
            title={summary}
            className="mt-0.5 line-clamp-2 leading-normal [overflow-wrap:anywhere]"
          >
            {summary}
          </p>
        )}
      </div>
      <ul className="flex flex-col gap-0.5">
        {rows.map((row) => (
          <li key={row.exceptionId}>
            <ExceptionRow
              ref={rowRef(row.exceptionId)}
              row={row}
              output={outputTypes.find(({ key }) => key === row.outputType)}
              isCurrent={row.exceptionId === current}
              isTabStop={row.exceptionId === tabStop}
              onPick={onPick}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Placeholder rows at an end whose page is being read. */
function EdgeSkeleton() {
  return (
    <ul aria-hidden="true">
      <SampleRowSkeletons count={SKELETON_EDGE_ROWS} />
    </ul>
  );
}

/** The groups: one stop of the Tab key for all of them, at the current exception. */
function Groups({ queue, ...links }: ExceptionLinks & { queue: ExceptionRows }) {
  const { rows, reach, reading } = queue;
  const { current } = links;
  const ids = useMemo(() => rows.map(({ exceptionId }) => exceptionId), [rows]);
  const groups = useMemo(() => groupsOf(rows), [rows]);
  const list = useRowList({ ids, reach }, current);
  return (
    <div
      ref={list.listRef}
      data-testid="ws-exception-queue"
      onKeyDown={list.onKeyDown}
      onScroll={list.onScroll}
      className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-(--space-sm) [overflow-anchor:none]"
    >
      {reading.before ? <EdgeSkeleton /> : null}
      {groups.map((group) => (
        <ExceptionGroup
          key={group[0].datasetItemId}
          rows={group}
          tabStop={ids.includes(current) ? current : ids.at(0)}
          rowRef={list.rowRef}
          {...links}
        />
      ))}
      {reading.after ? <EdgeSkeleton /> : null}
    </div>
  );
}

/** Props of {@link ExceptionColumn}. */
export interface ExceptionColumnProps extends ExceptionLinks {
  /** The rows, or why there are none. */
  queue: ExceptionQueueState;
  /** How many are left; null while it is not known. */
  pendingCount: number | null;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * 「最終例外池」 at the left (spec 04-02 §例外處置畫面的外殼 第 1 條): everything
 * that is left in the stage, one row each, under the item of the dataset it is
 * about. It has none of an annotator's states.
 */
export function ExceptionColumn(props: ExceptionColumnProps) {
  const { queue, pendingCount, className, ...links } = props;
  const { t } = useTranslation("annotationWorkspace");
  return (
    <ListColumn
      title={t("exception.list.title")}
      queue={queue}
      count={
        pendingCount === null
          ? null
          : t(pendingCount === 1 ? "exception.list.countOne" : "exception.list.count", {
              n: countText(pendingCount),
            })
      }
      skeleton={<SampleColumnSkeleton />}
      className={className}
    >
      {queue.kind === "rows" ? <Groups queue={queue} {...links} /> : null}
    </ListColumn>
  );
}
