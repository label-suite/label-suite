/**
 * Which unit is open while the list under it changes (leader-rulings ui-design
 * §負責人裁定; clarification Q7, Q17). Pure: others rule, too, so any reading may
 * have lost any of the units, also the open one.
 */
import type { LeaderRulingListData } from "@/api/generated/label-suite.schemas";

/** What it takes to know of a row. */
export type UnitRow = Pick<LeaderRulingListData, "unitId" | "isBlocked">;

/** The first unit he can open; null when each waits for his own annotation, or none is there. */
export function firstOpenable(rows: readonly UnitRow[]): string | null {
  return rows.find(({ isBlocked }) => !isBlocked)?.unitId ?? null;
}

/**
 * What to open once the open unit has left the list.
 *
 * @param before The rows with the unit still in them.
 * @param now The rows there are.
 * @param left The unit that left.
 * @returns The first one he can open after the place it had, else the nearest before it.
 */
export function openInstead(
  before: readonly UnitRow[],
  now: readonly UnitRow[],
  left: string,
): string | null {
  const openable = new Set(now.flatMap(({ unitId, isBlocked }) => (isBlocked ? [] : [unitId])));
  const at = before.findIndex(({ unitId }) => unitId === left);
  if (at < 0) return firstOpenable(now);
  const isThere = ({ unitId }: UnitRow) => openable.has(unitId);
  // One that is new since stands somewhere in between; it is no worse than none.
  const near = before.slice(at + 1).find(isThere) ?? before.slice(0, at).findLast(isThere);
  return near?.unitId ?? firstOpenable(now);
}

/** A reading of the list, and the page of it. */
export interface RowsRead {
  offset: number;
  limit: number;
  rows: readonly UnitRow[];
}

/**
 * What is open once a page was read.
 *
 * @param open The open unit; null when he closed it, undefined before one was opened.
 * @param before The reading before this one; null for the first since the block is drawn.
 * @param now The reading.
 * @returns The same three; a page he goes to begins with the first one he can open.
 */
export function openAfterReading(
  open: string | null | undefined,
  before: RowsRead | null,
  { offset, limit, rows }: RowsRead,
): string | null | undefined {
  const isOtherPage = before !== null && (before.offset !== offset || before.limit !== limit);
  if (isOtherPage || open === undefined) return firstOpenable(rows) ?? undefined;
  if (open === null || rows.some(({ unitId }) => unitId === open)) return open;
  // With nothing he can open it is left to the next reading.
  return openInstead(before?.rows ?? [], rows, open) ?? undefined;
}
