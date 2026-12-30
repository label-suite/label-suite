/**
 * The rules about a project leader's places and people, without React and
 * without requests (final-exceptions ui-design §左欄, §頁面與路由).
 */
import type { TFunction } from "i18next";

import type { ExceptionItemData, ExceptionPersonData } from "@/api/generated/label-suite.schemas";

import { annotatorName } from "../review/unit-name";

/** How near the end of the loaded rows he may come before the next page is read. */
const NEAR = 5;

/** Where an exception stands among the loaded rows. */
export interface ExceptionStanding {
  /** The nearest one before it that can be opened; null when none is loaded. */
  previous: string | null;
  /** The nearest one after it that can be opened; null when none is loaded. */
  next: string | null;
  /** The ends of the loaded rows at which more are wanted. */
  near: { before: boolean; after: boolean };
}

const NOWHERE: ExceptionStanding = {
  previous: null,
  next: null,
  near: { before: false, after: false },
};

/**
 * Finds an exception among the loaded rows. Those of an item he has to annotate
 * first are passed over, so more rows are wanted also when only such ones are
 * left at an end. One that is not there any more still has neighbours: those on
 * either side of the place it had.
 *
 * @param rows The loaded rows, in order.
 * @param exceptionId The exception.
 * @param place Its place as it was read last, from 1; null when it was not read.
 */
export function exceptionStanding(
  rows: readonly ExceptionItemData[],
  exceptionId: string | null,
  place: number | null,
): ExceptionStanding {
  const index = rows.findIndex((row) => row.exceptionId === exceptionId);
  const isOpen = ({ isBlocked }: ExceptionItemData) => !isBlocked;
  if (index < 0) {
    if (place === null) return NOWHERE;
    const before = rows.filter(({ position }) => position < place);
    const previous = before.findLast(isOpen)?.exceptionId ?? null;
    const next = rows.slice(before.length).find(isOpen)?.exceptionId ?? null;
    const isAny = rows.length > 0;
    return {
      ...{ previous, next },
      near: { before: isAny && previous === null, after: isAny && next === null },
    };
  }
  const previous = rows.slice(0, index).findLast(isOpen)?.exceptionId ?? null;
  const next = rows.slice(index + 1).find(isOpen)?.exceptionId ?? null;
  return {
    previous,
    next,
    near: {
      before: index < NEAR || previous === null,
      after: rows.length - 1 - index < NEAR || next === null,
    },
  };
}

/** The rows of every page, each once: what is settled meanwhile moves the others up a page. */
export function rowsOf(
  pages: readonly { items: readonly ExceptionItemData[] }[],
): ExceptionItemData[] {
  const rows = pages.flatMap(({ items }) => items).map((row) => [row.exceptionId, row] as const);
  return [...new Map(rows).values()];
}

/** What somebody who had a part in the unit is called (spec 04-02 §例外處置畫面的外殼 第 9 條). */
export function personName(
  { name, shortCode, deletedCode }: ExceptionPersonData,
  t: TFunction<"annotationWorkspace">,
): string {
  return annotatorName({ name, code: name === null ? deletedCode : shortCode }, t);
}
