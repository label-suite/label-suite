/**
 * Matching output columns to the chosen output types and seeding the settings
 * (system-design §從資料集帶入的資料從哪裡來 第 5 條、§帶入的種法; design D6;
 * clarification Q1, Q7, Q11; spec task-label-config 「從資料集帶入預設值」
 * 「帶入依資料形狀對應到輸出類型」「帶入的資料錯誤」).
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../../task-new-fixtures.test-helper";
import type { ConfigDraft } from "../config-document";
import { paletteColor } from "../entity-palette";
import { defaultSettings } from "../output-config";
import { taskConfigCatalog } from "../validate-task-config";
import { mergePrefillSummaries } from "./merge-prefill";
import { planPrefill, selectionOverflow } from "./plan-prefill";
import { PREFILL_LIMITS, fileOf } from "./prefill.test-helper";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);

/** The draft step two starts from: the chosen types with their defaults. */
function draftOf(outputTypeKeys: string[], inputTypeKey = "single_item"): ConfigDraft {
  return {
    inputTypeKey,
    outputTypeKeys,
    outputSettings: Object.fromEntries(
      outputTypeKeys.map((key) => {
        const declaration = CATALOG.declarations[key];
        if (declaration === undefined) throw new Error(`no declaration for ${key}`);
        return [key, defaultSettings(declaration)];
      }),
    ),
    itemNames: [],
  };
}

function plan(records: Record<string, unknown>[], columns: string[], chosen: string[]) {
  const merged = mergePrefillSummaries([fileOf(records, columns)], PREFILL_LIMITS);
  const draft = draftOf(chosen);
  return { result: planPrefill(merged, draft, CATALOG), draft };
}

const end = (start: number, finish: number, text: string) => ({ start, end: finish, text });

describe("planPrefill: seeding", () => {
  it("[03-02-S131] single label: options from the values in order, the first record preselected", () => {
    const { result } = plan(
      ["neg", "pos", "neg", "neu"].map((sentiment) => ({ sentiment })),
      ["sentiment"],
      ["single_label"],
    );

    expect(result.outputSettings?.single_label?.label_options).toEqual([
      { name: "neg", color: paletteColor(0) },
      { name: "pos", color: paletteColor(1) },
      { name: "neu", color: paletteColor(2) },
    ]);
    expect(result.seeded).toEqual([["single_label", "label_options"]]);
    expect(result.firstValues).toEqual([["single_label", { shape: "label", value: "neg" }]]);
    expect(result.errors).toEqual([]);
  });

  it("[03-02-S132] multi label: paths merge into a tree, the preview uses the first record only", () => {
    const { result } = plan(
      [{ labels: [["emotion", "joy"]] }, { labels: [["emotion", "anger"], ["topic"]] }],
      ["labels"],
      ["multi_label"],
    );

    expect(result.outputSettings?.multi_label?.label_options).toEqual([
      {
        id: "emotion",
        name: "emotion",
        color: null,
        children: [
          { id: "joy", name: "joy", color: paletteColor(0), children: [] },
          { id: "anger", name: "anger", color: paletteColor(1), children: [] },
        ],
      },
      { id: "topic", name: "topic", color: paletteColor(2), children: [] },
    ]);
    expect(result.firstValues).toEqual([
      ["multi_label", { shape: "label_paths", value: [["emotion", "joy"]] }],
    ]);
  });

  it("多標籤從一層清單帶入: flat lists give a one-level tree", () => {
    const { result } = plan(
      [{ labels: ["joy", "fear"] }, { labels: ["fear", "calm"] }],
      ["labels"],
      ["multi_label"],
    );

    expect(result.outputSettings?.multi_label?.label_options).toEqual(
      ["joy", "fear", "calm"].map((id, i) => ({
        id,
        name: id,
        color: paletteColor(i),
        children: [],
      })),
    );
    expect(result.firstValues).toEqual([
      ["multi_label", { shape: "label_list", value: ["joy", "fear"] }],
    ]);
  });

  it("[03-02-S133] multi dimension: dimensions from the keys, ranges from every record", () => {
    const { result } = plan(
      [{ scores: { valence: 0.2, arousal: 0.7 } }, { scores: { valence: 1, arousal: 0 } }],
      ["scores"],
      ["multi_dimension"],
    );

    expect(result.outputSettings?.multi_dimension?.dimensions).toEqual([
      { name: "valence", min: 0, max: 1, step: 0.01 },
      { name: "arousal", min: 0, max: 1, step: 0.01 },
    ]);
    expect(result.firstValues).toEqual([
      [
        "multi_dimension",
        {
          shape: "number_map",
          value: [
            ["valence", 0.2],
            ["arousal", 0.7],
          ],
        },
      ],
    ]);
  });

  it("infers wider ranges for negative and large values", () => {
    const { result } = plan(
      [{ scores: { mood: -4, size: 12, count: 3 } }, { scores: { mood: 2, size: 2.5, count: 1 } }],
      ["scores"],
      ["multi_dimension"],
    );

    expect(result.outputSettings?.multi_dimension?.dimensions).toEqual([
      { name: "mood", min: -6, max: 6, step: 1 },
      { name: "size", min: 1, max: 18, step: 0.1 },
      { name: "count", min: 1, max: 5, step: 1 },
    ]);
  });

  it("[03-02-S134] relation: semantic types in first-seen order", () => {
    const triple = (type: string) => ({
      e1: end(0, 1, "a"),
      rel: "r",
      e2: end(2, 3, "b"),
      relation_type: type,
    });
    const { result } = plan(
      [{ relations: [triple("causes"), triple("part_of")] }, { relations: [triple("causes")] }],
      ["relations"],
      ["relation_identification"],
    );

    expect(result.outputSettings?.relation_identification?.relation_types).toEqual([
      "causes",
      "part_of",
    ]);
  });

  it("認不出語意類型時維持空的: triples without a type seed an empty list", () => {
    const { result } = plan(
      [{ relations: [{ e1: end(0, 1, "a"), rel: "r", e2: end(2, 3, "b") }] }],
      ["relations"],
      ["relation_identification"],
    );

    expect(result.outputSettings?.relation_identification?.relation_types).toEqual([]);
    expect(result.firstValues[0]?.[1]?.shape).toBe("triples");
  });

  it("spans, numbers and text seed no setting but initialise the preview", () => {
    const { result, draft } = plan(
      [{ spans: [{ start: 0, end: 3, label: "PER" }], score: 3 }],
      ["spans", "score"],
      ["sequence_tagging", "single_dimension"],
    );

    expect(result.outputSettings).toEqual(draft.outputSettings);
    expect(result.seeded).toEqual([]);
    expect(result.firstValues).toEqual([
      [
        "sequence_tagging",
        { shape: "spans", value: [{ segment: null, start: 0, end: 3, label: "PER" }] },
      ],
      ["single_dimension", { shape: "number", value: 3 }],
    ]);
  });

  it("does not change the draft", () => {
    const merged = mergePrefillSummaries([fileOf([{ s: "pos" }], ["s"])], PREFILL_LIMITS);
    const draft = draftOf(["single_label"]);
    const before = structuredClone(draft);

    planPrefill(merged, draft, CATALOG);

    expect(draft).toEqual(before);
  });
});

describe("planPrefill: matching columns to types (Q11)", () => {
  it("兩欄依形狀各自帶入: each column goes to the type its shape matches", () => {
    const { result } = plan(
      [{ scores: { valence: 0.5 }, sentiment: "pos" }],
      ["scores", "sentiment"],
      ["single_label", "multi_dimension"],
    );

    expect(result.sources).toEqual([
      ["single_label", "sentiment"],
      ["multi_dimension", "scores"],
    ]);
  });

  it("一欄同時對到兩種類型時不帶入: one spans column for two span types", () => {
    const { result, draft } = plan(
      [{ spans: [{ start: 0, end: 1, label: "A" }] }],
      ["spans"],
      ["sequence_tagging", "entity_recognition"],
    );

    expect(result.sources).toEqual([]);
    expect(result.firstValues).toEqual([]);
    expect(result.outputSettings).toEqual(draft.outputSettings);
    expect(result.errors).toEqual([]);
  });

  it("a string column for single label and free text matches both and goes to neither", () => {
    const { result } = plan([{ out: "pos" }], ["out"], ["single_label", "free_text"]);

    expect(result.sources).toEqual([]);
  });

  it("兩欄對到同一種類型時都不帶入: two string columns for one single label", () => {
    const { result, draft } = plan(
      [{ label_a: "x", label_b: "y" }],
      ["label_a", "label_b"],
      ["single_label"],
    );

    expect(result.sources).toEqual([]);
    expect(result.outputSettings).toEqual(draft.outputSettings);
    expect(result.errors).toEqual([]);
  });

  it("a column of unknown shape matches nothing and is no error", () => {
    const { result } = plan(
      [{ spans: [{ begin: 0, finish: 3, tag: "PER" }] }],
      ["spans"],
      ["sequence_tagging"],
    );

    expect(result.sources).toEqual([]);
    expect(result.errors).toEqual([]);
  });
});

describe("planPrefill: data errors and the check", () => {
  it("[03-02-S158] mixed formats block multi label with the row and column", () => {
    const { result, draft } = plan(
      [{ labels: ["joy"] }, { labels: [["emotion", "joy"]] }],
      ["labels"],
      ["multi_label"],
    );

    expect(result.errors).toEqual([
      { row: 2, column: "labels", code: "mixed_shapes", outputType: "multi_label" },
    ]);
    expect(result.outputSettings?.multi_label).toEqual(draft.outputSettings.multi_label);
    expect(result.firstValues).toEqual([]);
  });

  it("a blocked type does not stop another type's seeding", () => {
    const { result } = plan(
      [
        { labels: [["emotion", 1]], sentiment: "pos" },
        { labels: [["x"]], sentiment: "neg" },
      ],
      ["labels", "sentiment"],
      ["single_label", "multi_label"],
    );

    expect(result.errors).toEqual([
      { row: 1, column: "labels", code: "non_string_segment", outputType: "multi_label" },
    ]);
    expect(result.outputSettings?.single_label?.label_options).toHaveLength(2);
  });

  it("[03-02-S112] a merged tree of 501 nodes is not applied at all", () => {
    const first = fileOf(
      Array.from({ length: 300 }, (_, i) => ({ labels: [`a${String(i)}`] })),
      ["labels"],
    );
    const second = fileOf(
      Array.from({ length: 201 }, (_, i) => ({ labels: [`b${String(i)}`] })),
      ["labels"],
    );
    const merged = mergePrefillSummaries([first, second], PREFILL_LIMITS);
    const draft = draftOf(["multi_label"]);

    const result = planPrefill(merged, draft, CATALOG);

    expect(result.outputSettings).toBeNull();
    expect(result.problems).toContainEqual({
      path: ["outputs", 0, "config", "label_options"],
      code: "too_many_nodes",
      outputType: "multi_label",
    });
  });
});

describe("selectionOverflow: [03-02-S157] from selectionCounts, without reading again", () => {
  const counts = [1, 2, 3, 3];

  it("points at the first row selecting more than the limit, with its count", () => {
    expect(selectionOverflow(counts, 2, 10)).toEqual({ row: 3, count: 4 });
    expect(selectionOverflow(counts, 1, 10)).toEqual({ row: 2, count: 2 });
  });

  it("has nothing once the limit covers every row", () => {
    expect(selectionOverflow(counts, 4, 10)).toBeNull();
  });

  it("treats 0 and a limit above the selectable count as no limit", () => {
    expect(selectionOverflow(counts, 0, 10)).toBeNull();
    expect(selectionOverflow(counts, 3, 2)).toBeNull();
  });
});

describe("planPrefill: types and columns it cannot use", () => {
  it("skips a chosen type the catalog does not declare", () => {
    const merged = mergePrefillSummaries(
      [fileOf([{ sentiment: "pos" }, { sentiment: "neg" }], ["sentiment"])],
      PREFILL_LIMITS,
    );
    const draft = {
      ...draftOf(["single_label"]),
      outputTypeKeys: ["single_label", "no_such_type"],
    };

    const result = planPrefill(merged, draft, CATALOG);

    expect(result.sources).toEqual([["single_label", "sentiment"]]);
  });

  it("matches a list column of flat labels to a type that takes labels or text", () => {
    const { result } = plan(
      [{ labels: ["joy", "anger"] }, { labels: ["joy"] }],
      ["labels"],
      ["multi_label"],
    );

    expect(result.sources).toEqual([["multi_label", "labels"]]);
    expect(result.selectionCounts).toHaveLength(1);
  });

  it("leaves an empty column and a draft without settings for the type alone", () => {
    const merged = mergePrefillSummaries(
      [fileOf([{ sentiment: null }, { sentiment: null }], ["sentiment"])],
      PREFILL_LIMITS,
    );
    const draft: ConfigDraft = { ...draftOf(["single_label"]), outputSettings: {} };

    const result = planPrefill(merged, draft, CATALOG);

    expect(result.seeded).toEqual([]);
    expect(result.errors).toEqual([]);
  });
});
