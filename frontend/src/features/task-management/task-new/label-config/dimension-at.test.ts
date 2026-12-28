/**
 * The dimension a problem is about, as its sentence reads it: a number that is
 * not finite (the editor's text may say `.inf`) is not a range to write.
 */
import { describe, expect, it } from "vitest";

import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import { dimensionAt } from "./dimension-at";

const SINGLE = {
  fields: [
    {
      kind: "dimension",
      dimensionKeys: { name: "dimension_name", min: "min", max: "max", step: "step" },
    },
  ],
} as unknown as TaskOutputSettings;

describe("dimensionAt", () => {
  it("names the range of a single dimension", () => {
    expect(dimensionAt(SINGLE, [], { dimension_name: "流暢度", min: 1, max: 6, step: 2 })).toEqual({
      name: "流暢度",
      range: "5",
    });
  });

  it.each([Infinity, -Infinity, NaN])("leaves the range empty for %d, without a throw", (bad) => {
    expect(
      dimensionAt(SINGLE, [], { dimension_name: "流暢度", min: 1, max: bad, step: 7 }),
    ).toEqual({
      name: "流暢度",
      range: "",
    });
    expect(
      dimensionAt(SINGLE, [], { dimension_name: "流暢度", min: bad, max: 6, step: 7 }).range,
    ).toBe("");
  });

  it("does the same for the item of a dimension list", () => {
    const list = { fields: [] } as unknown as TaskOutputSettings;

    expect(
      dimensionAt(list, ["dimensions", 0, "max"], {
        dimensions: [{ name: "valence", min: 1, max: Infinity, step: 7 }],
      }),
    ).toEqual({ name: "valence", range: "" });
  });
});
