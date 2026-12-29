import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { ListColumn } from "./list-column";
import { countText } from "./numbers";
import {
  SampleColumnSkeleton,
  SampleRowSkeletons,
  SKELETON_EDGE_ROWS,
} from "./sample-column-skeleton";
import { SampleRow } from "./sample-row";
import { useRowList } from "./use-row-list";
import type { QueueRows, QueueState } from "./workspace-model";

/** What the rows need besides their data. */
interface RowLinks {
  /** The item in the address. */
  current: string;
  /** The address of an item. */
  hrefOf: (datasetItemId: string) => string;
  /** Moves to an item without leaving the page. */
  onPick: (datasetItemId: string) => void;
}

/** Props of {@link SampleRows}. */
interface SampleRowsProps extends RowLinks {
  /** The loaded rows. */
  queue: QueueRows;
}

/** The rows: one stop of the Tab key, at the current one, and placeholders at an end being read. */
function SampleRows({ queue, current, hrefOf, onPick }: SampleRowsProps) {
  const { rows, reach } = queue;
  const ids = useMemo(() => rows.map(({ datasetItemId }) => datasetItemId), [rows]);
  const list = useRowList({ ids, reach }, current);
  const stop = queue.rows.some(({ datasetItemId }) => datasetItemId === current)
    ? current
    : queue.rows.at(0)?.datasetItemId;

  return (
    <div
      ref={list.listRef}
      data-testid="ws-sample-list"
      onKeyDown={list.onKeyDown}
      onScroll={list.onScroll}
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-(--space-sm) [overflow-anchor:none]"
    >
      <ol className="flex flex-col gap-0.5">
        {queue.reading.before ? <SampleRowSkeletons count={SKELETON_EDGE_ROWS} /> : null}
        {queue.rows.map((row) => (
          <li key={row.datasetItemId}>
            <SampleRow
              ref={list.rowRef(row.datasetItemId)}
              row={row}
              current={row.datasetItemId === current}
              tabStop={row.datasetItemId === stop}
              href={hrefOf(row.datasetItemId)}
              onPick={onPick}
            />
          </li>
        ))}
        {queue.reading.after ? <SampleRowSkeletons count={SKELETON_EDGE_ROWS} /> : null}
      </ol>
    </div>
  );
}

/** Props of {@link SampleColumn}. */
export interface SampleColumnProps extends RowLinks {
  /** The rows, or why there are none. */
  queue: QueueState;
  /** How many items are his; null while it is not known. */
  itemCount: number | null;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * 「標記清單」 at the left (annotation-workspace-open ui-design §左欄): the
 * reader's own items in the list's order. It has no filter, no search and no
 * round in its title; the count is his own.
 */
export function SampleColumn({ queue, itemCount, className, ...links }: SampleColumnProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <ListColumn
      queue={queue}
      count={
        itemCount === null
          ? null
          : t(itemCount === 1 ? "samples.countOne" : "samples.count", {
              total: countText(itemCount),
            })
      }
      skeleton={<SampleColumnSkeleton />}
      className={className}
    >
      {queue.kind === "rows" ? <SampleRows queue={queue} {...links} /> : null}
    </ListColumn>
  );
}
