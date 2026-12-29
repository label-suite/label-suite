/**
 * The rules about a reviewer's places and pages, without React and without
 * requests (annotation-review-unit ui-design §頁面與路由, §左欄).
 */
import type {
  ReviewWorkspaceData,
  ReviewWorkspaceUnitData,
  ReviewWorkspaceUnitDataPage,
} from "@/api/generated/label-suite.schemas";

import { PAGE_SIZE, pageOf } from "../workspace-rules";
import type { ReviewFrameAnswer, WantedUnit } from "./review-reads";
import type { UnitTitle } from "./review-snapshot";

/** How near the end of the loaded rows he may come before the next page is read. */
const NEAR = 5;

/** The unit he is at. */
export interface UnitPlace extends UnitTitle {
  /** Null when the annotator has not submitted anything. */
  unitId: string | null;
  /** What the screen says instead of a unit; null when there is one. */
  branch: "empty" | "off_roster" | null;
  datasetItemId: string;
  /** Its place in the left column, from 1; null when it is not in there. */
  position: number | null;
}

/** Whether two addresses name the same. */
export function isSameUnit(a: WantedUnit, b: WantedUnit): boolean {
  return a.datasetItemId === b.datasetItemId && a.annotatorId === b.annotatorId;
}

/** What a place is called in the address. */
export function addressOf({ datasetItemId, annotator }: UnitPlace): WantedUnit {
  return { datasetItemId, annotatorId: annotator?.annotatorId ?? null };
}

/** The place of a row of the left column. */
export function placeOfRow({
  unitId,
  position,
  annotator,
  sample,
}: ReviewWorkspaceUnitData): UnitPlace {
  const { datasetItemId, sampleId } = sample;
  return { unitId, branch: null, datasetItemId, sampleId, annotator, position };
}

/** What the frame opens; null when he has no unit at all. */
export function placeOfFrame({ current }: ReviewWorkspaceData): UnitPlace | null {
  if (current === null) return null;
  return { ...current, branch: current.unitId === null ? (current.branch ?? "empty") : null };
}

/**
 * Where he is. The frame decides when it was asked about this very address:
 * an address that names nothing to open leads to the unit it says instead.
 * After a move the row he picked says it.
 *
 * @param wanted What the address names.
 * @param answer The frame on the screen.
 * @param moved The place he moved to last.
 * @param rows The loaded rows.
 * @returns Null when only another answer of the frame can say it.
 */
export function placeNow(
  wanted: WantedUnit,
  answer: ReviewFrameAnswer,
  moved: UnitPlace | null,
  rows: readonly ReviewWorkspaceUnitData[],
): UnitPlace | null {
  if (isSameUnit(answer.asked, wanted)) return placeOfFrame(answer.frame);
  if (moved !== null && isSameUnit(addressOf(moved), wanted)) return moved;
  const row = rows.map(placeOfRow).find((place) => isSameUnit(addressOf(place), wanted));
  if (row !== undefined) return row;
  const opened = placeOfFrame(answer.frame);
  return opened !== null && isSameUnit(addressOf(opened), wanted) ? opened : null;
}

/** Where a unit stands among the loaded rows. */
export interface UnitStanding {
  /** Its row; undefined when it is not loaded. */
  row: ReviewWorkspaceUnitData | undefined;
  /** The nearest one before it that can be opened, when that is loaded. */
  previous: ReviewWorkspaceUnitData | null;
  /** The nearest one after it that can be opened, when that is loaded. */
  next: ReviewWorkspaceUnitData | null;
  /** The ends of the loaded rows at which more are wanted. */
  near: { before: boolean; after: boolean };
}

/**
 * Finds a unit among the loaded rows. The units of an item he has to annotate
 * first are passed over, so more rows are wanted also when only such ones are
 * left at an end.
 */
export function unitStanding(
  rows: readonly ReviewWorkspaceUnitData[],
  unitId: string | null,
): UnitStanding {
  const index = rows.findIndex((row) => row.unitId === unitId);
  if (index < 0) {
    return { row: undefined, previous: null, next: null, near: { before: false, after: false } };
  }
  const isOpen = ({ blocked }: ReviewWorkspaceUnitData) => !blocked;
  const previous = rows.slice(0, index).findLast(isOpen) ?? null;
  const next = rows.slice(index + 1).find(isOpen) ?? null;
  return {
    row: rows[index],
    previous,
    next,
    near: {
      before: index < NEAR || previous === null,
      after: rows.length - 1 - index < NEAR || next === null,
    },
  };
}

/**
 * Whether the left column and the frame speak of the same share: the same
 * count, and at the opened unit's place that unit. A place that is not loaded
 * says nothing.
 */
export function agreesWithFrame(
  { current, unitCount }: ReviewWorkspaceData,
  pages: readonly ReviewWorkspaceUnitDataPage[],
): boolean {
  if (pages.some(({ total }) => total !== unitCount)) return false;
  const position = current?.position ?? null;
  if (position === null) return true;
  const page = pages.find(({ offset }) => offset === pageOf(position) * PAGE_SIZE);
  if (page === undefined) return true;
  return page.items.at((position - 1) % PAGE_SIZE)?.unitId === current?.unitId;
}
