/**
 * What the answer controls read from an output type's declared fields and its
 * settings: by the kind of a field, never by the output type (Hard Rule 5).
 * A value of another shape reads as nothing set.
 */
import { describe, expect, it } from "vitest";

import {
  allowsOverlap,
  type AnswerField,
  dimensionSettings,
  instructionSettings,
  labelSettings,
  numberSetting,
  relationTypeSettings,
  snapSetting,
  treeOptions,
} from "./answer-settings";

const field = (key: string, kind: string): AnswerField => ({ key, kind });
const LABELS = [
  { name: "A", color: "#10B981" },
  { name: " ", color: "#10B981" },
  { name: "B" },
  "x",
];

describe("answer settings", () => {
  it.each(["label_list", "label_tree"])("reads the named labels of the first %s field", (kind) => {
    const fields = [field("other", "text"), field("names", kind)];

    expect(labelSettings(fields, { names: LABELS })).toEqual([
      { name: "A", color: "#10B981" },
      { name: "B", color: null },
    ]);
    expect(labelSettings(fields, {})).toEqual([]);
    expect(labelSettings([], { names: LABELS })).toEqual([]);
  });

  it("reads the snapping unit, character without one", () => {
    const fields = [field("unit", "choice")];

    expect(snapSetting(fields, { unit: "word" })).toBe("word");
    expect(snapSetting(fields, { unit: 3 })).toBe("character");
    expect(snapSetting([], { unit: "word" })).toBe("character");
  });

  it("allows an overlap only when the switch is on", () => {
    const fields = [field("over", "boolean")];

    expect(allowsOverlap(fields, { over: true })).toBe(true);
    for (const settings of [{}, { over: false }, { over: "yes" }])
      expect(allowsOverlap(fields, settings)).toBe(false);
    expect(allowsOverlap([], { over: true })).toBe(false);
  });

  it("reads one dimension from its four keys and several from their list", () => {
    const dimensionKeys = { name: "n", min: "lo", max: "hi", step: "by" };
    const scale = { name: "s", min: 1, max: 5, step: 2 };

    expect(
      dimensionSettings([{ ...field("one", "dimension"), dimensionKeys }], {
        n: "s",
        lo: 1,
        hi: 5,
        by: 2,
      }),
    ).toEqual([scale]);
    expect(
      dimensionSettings([field("many", "dimension_list")], { many: [scale, "x", { name: "t" }] }),
    ).toEqual([scale, { name: "t", min: undefined, max: undefined, step: undefined }]);
    expect(dimensionSettings([field("many", "dimension_list")], {})).toEqual([]);
  });

  it("reads the two instructions in field order, blank without them", () => {
    const fields = [field("in", "text"), field("out", "text")];

    expect(instructionSettings(fields, { out: "作答", in: "閱讀" })).toEqual({
      input: "閱讀",
      output: "作答",
    });
    expect(instructionSettings(fields, { in: 3 })).toEqual({ input: "", output: "" });
  });

  it("reads the one number, 0 for no limit", () => {
    const fields = [field("max", "number")];

    expect(numberSetting(fields, { max: 3 })).toBe(3);
    for (const settings of [{}, { max: 0 }, { max: -1 }, { max: "3" }, { max: null }])
      expect(numberSetting(fields, settings)).toBe(0);
  });

  it("reads the relation types that are texts", () => {
    const fields = [field("types", "tag_list")];

    expect(relationTypeSettings(fields, { types: ["causes", 1, "part_of"] })).toEqual([
      "causes",
      "part_of",
    ]);
    expect(relationTypeSettings(fields, {})).toEqual([]);
  });

  it("flattens the label tree in order, each node with its path of names and of ids", () => {
    const joy = { id: "joy", name: "", color: "#10B981", children: [] };
    const tree = [{ id: "e", name: "emotion", color: null, children: [joy] }];

    expect(treeOptions([field("tree", "label_tree")], { tree })).toEqual([
      { id: "e", name: "emotion", path: "emotion", depth: 1, idPath: ["e"] },
      { id: "joy", name: "joy", path: "emotion › ", depth: 2, idPath: ["e", "joy"] },
    ]);
    expect(treeOptions([field("tree", "label_tree")], { tree: "x" })).toEqual([]);
  });
});
