import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewWorkspaceUnitData } from "@/api/generated/label-suite.schemas";
import { Skeleton } from "@/components/ui/skeleton";

import { ListColumn } from "../list-column";
import { countText } from "../numbers";
import { SampleRowSkeletons, SKELETON_EDGE_ROWS } from "../sample-column-skeleton";
import { useRowList } from "../use-row-list";
import type { UnitQueueState, UnitRows } from "./review-model";
import { UnitGroup } from "./unit-group";

type Group = [ReviewWorkspaceUnitData, ...ReviewWorkspaceUnitData[]];

/** The rows by their item: those of one stand together, also when they came with two pages. */
function groupsOf(rows: readonly ReviewWorkspaceUnitData[]): Group[] {
  const groups: Group[] = [];
  for (const unit of rows) {
    const last = groups.at(-1);
    if (last?.[0].sample.datasetItemId === unit.sample.datasetItemId) last.push(unit);
    else groups.push([unit]);
  }
  return groups;
}

/** Placeholder rows at an end whose page is being read. */
function EdgeSkeleton() {
  return (
    <ul aria-hidden="true">
      <SampleRowSkeletons count={SKELETON_EDGE_ROWS} />
    </ul>
  );
}

/** The column before its first rows are there: two items with three units each. */
function UnitColumnSkeleton() {
  return (
    <div aria-hidden="true" className="flex-1 overflow-hidden p-(--space-sm)">
      {[0, 1].map((index) => (
        <div
          key={index}
          data-testid="ws-unit-group-skeleton"
          className="border-border pb-(--space-sm) not-first:border-t not-first:pt-(--space-sm)"
        >
          <div className="flex flex-col gap-1.5 px-3 pt-0.5 pb-1.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <EdgeSkeleton />
        </div>
      ))}
    </div>
  );
}

/** What the rows need besides their data. */
interface UnitLinks {
  /** The unit in the address. */
  current: string;
  /** Moves to a unit without leaving the page. */
  onPick: (unitId: string) => void;
}

/** The groups: one stop of the Tab key for all of them, at the current unit. */
function Groups({ queue, current, onPick }: UnitLinks & { queue: UnitRows }) {
  const { rows, reach, reading } = queue;
  const ids = useMemo(() => rows.map(({ unitId }) => unitId), [rows]);
  const groups = useMemo(() => groupsOf(rows), [rows]);
  const list = useRowList({ ids, reach }, current);
  const stop = ids.includes(current) ? current : ids.at(0);
  return (
    <div
      ref={list.listRef}
      data-testid="ws-unit-list"
      onKeyDown={list.onKeyDown}
      onScroll={list.onScroll}
      className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-(--space-sm) [overflow-anchor:none]"
    >
      {reading.before ? <EdgeSkeleton /> : null}
      {groups.map((units) => (
        <UnitGroup
          key={units[0].sample.datasetItemId}
          units={units}
          current={current}
          tabStop={stop}
          onPick={onPick}
          rowRef={list.rowRef}
        />
      ))}
      {reading.after ? <EdgeSkeleton /> : null}
    </div>
  );
}

/** Props of {@link UnitColumn}. */
export interface UnitColumnProps extends UnitLinks {
  /** The rows, or why there are none. */
  queue: UnitQueueState;
  /** How many units are his; null while it is not known. */
  unitCount: number | null;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * 「標記清單」 of a reviewer (annotation-review-unit ui-design §左欄): the same
 * column as an annotator's, with one row for each unit under the item it is
 * about.
 */
export function UnitColumn({ queue, unitCount, className, ...links }: UnitColumnProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <ListColumn
      queue={queue}
      count={
        unitCount === null
          ? null
          : t(unitCount === 1 ? "samples.countOne" : "samples.count", {
              total: countText(unitCount),
            })
      }
      skeleton={<UnitColumnSkeleton />}
      className={className}
    >
      {queue.kind === "rows" ? <Groups queue={queue} {...links} /> : null}
    </ListColumn>
  );
}
