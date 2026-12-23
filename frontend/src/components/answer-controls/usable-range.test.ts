/** Which settings of a dimension a slider can be drawn for. */
import { expect, it } from "vitest";

import { usableRange } from "./dimension-range";

it("takes a finite range whose minimum is below its maximum and whose step is above 0", () => {
  expect(usableRange({ min: 1, max: 6, step: 7 })).toEqual({ min: 1, max: 6, step: 7 });
  for (const wrong of [
    { min: 6, max: 1, step: 1 },
    { min: 1, max: 1, step: 1 },
    { min: 1, max: 6, step: 0 },
    { min: 1, max: Number.POSITIVE_INFINITY, step: 1 },
    { min: null, max: 6, step: 1 },
    { min: 1, max: 6, step: "1" },
  ])
    expect(usableRange(wrong)).toBeNull();
});
