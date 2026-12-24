/**
 * Which placeholder answers may stay on screen while the answer for new
 * conditions is on its way (list-page-stays-mounted system-design §換條件時的
 * 載入中).
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useKeepsOldRows, type OldRowsRead } from "./use-keeps-old-rows";

const ROWS: OldRowsRead = { isPlaceholderData: false, isError: false, rowCount: 3 };
const EMPTY: OldRowsRead = { ...ROWS, rowCount: 0 };
const FAILED: OldRowsRead = { ...ROWS, isError: true, rowCount: 0 };
/** The answer of earlier conditions, handed over while the new ones are read. */
const OLD_ROWS: OldRowsRead = { ...ROWS, isPlaceholderData: true };
const OLD_EMPTY: OldRowsRead = { ...EMPTY, isPlaceholderData: true };

/** What the hook says after each of `reads` in turn. */
function answers(...reads: OldRowsRead[]): boolean[] {
  const [first, ...rest] = reads;
  if (first === undefined) return [];
  const view = renderHook((read: OldRowsRead) => useKeepsOldRows(read), { initialProps: first });
  return [
    view.result.current,
    ...rest.map((read) => {
      view.rerender(read);
      return view.result.current;
    }),
  ];
}

describe("useKeepsOldRows", () => {
  it("keeps the rows of the earlier conditions", () => {
    expect(answers(ROWS, OLD_ROWS, ROWS)).toEqual([true, true, true]);
  });

  it("does not keep an earlier answer without rows", () => {
    expect(answers(EMPTY, OLD_EMPTY)).toEqual([true, false]);
  });

  it("does not bring back rows from before a read that failed", () => {
    expect(answers(ROWS, OLD_ROWS, FAILED, OLD_ROWS, OLD_ROWS)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("keeps rows again once a real answer followed the failure", () => {
    expect(answers(FAILED, OLD_ROWS, ROWS, OLD_ROWS)).toEqual([true, false, true, true]);
  });

  it("lets every answer of its own through, an empty one, a failure and the first read too", () => {
    expect(answers(EMPTY, FAILED, EMPTY)).toEqual([true, true, true]);
  });
});
