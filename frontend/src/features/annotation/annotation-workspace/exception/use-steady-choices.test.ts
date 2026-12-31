/**
 * How far the page moves so that the four decisions stay where they are on the
 * screen (spec 04-02 §例外處置畫面的外殼 第 15 條; 04-02-S495). jsdom has no layout,
 * so only the numbers are looked at here; a real browser is asked in the end-to-end
 * test.
 */
import { describe, expect, it } from "vitest";

import { steadied } from "./use-steady-choices";

describe("steadied", () => {
  it.each([
    ["nothing moved", { before: 300, now: 300, scrolled: 50, most: 900 }, [50, 0, 0]],
    [
      "the question left above: the page goes up",
      { before: 300, now: 120, scrolled: 400, most: 900 },
      [220, 0, 0],
    ],
    [
      "the question came back: the page goes down",
      { before: 120, now: 300, scrolled: 220, most: 900 },
      [400, 0, 0],
    ],
    [
      "at the very top there is nothing to scroll up: room above",
      { before: 500, now: 320, scrolled: 0, most: 900 },
      [0, 180, 0],
    ],
    [
      "part of it can be scrolled, and the rest is room above",
      { before: 500, now: 320, scrolled: 100, most: 900 },
      [0, 80, 0],
    ],
    [
      "the page became too short to scroll that far: room below",
      { before: 120, now: 300, scrolled: 700, most: 750 },
      [880, 0, 130],
    ],
  ])("%s", (_what, given, [to, above, below]) => {
    expect(steadied(given)).toEqual({ to, above, below });
  });
});
