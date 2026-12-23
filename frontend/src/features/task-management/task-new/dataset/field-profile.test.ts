/**
 * Column profiling over every record (task-new-basics design D2; spec
 * task-creation 「欄位預覽」「欄位用途與缺值回饋」; clarification Q13 on what is
 * missing). Samples come from the in-memory sample builder.
 */
import { describe, expect, it } from "vitest";

import { datasetSample, type CaseName } from "./dataset-samples.test-helper";
import {
  MISSING_REFS_CAP,
  isMissingValue,
  completeColumns,
  mergeSummaries,
  outputCounts,
  profileFields,
  summarizeRecords,
  type SourceSummary,
  type FieldProfile,
} from "./field-profile";
import { SHAPE_ROWS, TABLE_ROWS, TITLE_ROWS } from "./record-views";
import {
  decodeDatasetText,
  extractRecords,
  findRecordSources,
  parseDatasetText,
  type DatasetRecord,
} from "./record-source";

function records(name: CaseName): DatasetRecord[] {
  const decoded = decodeDatasetText(datasetSample(name).bytes);
  if (!decoded.ok) throw new Error(`${name} does not decode`);
  const parsed = parseDatasetText(decoded.text);
  if (!parsed.ok) throw new Error(`${name} does not parse`);
  const best = findRecordSources(parsed.root)[0];
  return (best && extractRecords(parsed.root, best.path)) ?? [];
}

function field(profile: ReturnType<typeof profileFields>, column: string): FieldProfile {
  const found = profile.fields.get(column);
  if (found === undefined) throw new Error(`no column ${column}`);
  return found;
}

describe("isMissingValue", () => {
  it("counts a missing key, null, blank text, [] and {} as missing; 0 and false as present", () => {
    expect([undefined, null, "", "   ", [], {}].map(isMissingValue)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect([0, false, "a", [0], { a: 1 }].map(isMissingValue)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("profileFields", () => {
  it("[03-02-S20] makes a key only some records have a column, missing where absent", () => {
    const rows = [
      { id: "a", text: "x" },
      { id: "b", text: "y" },
      { id: "c", text: "z", note: "n" },
    ];

    const profile = profileFields(rows);

    expect(profile.columns).toEqual(["id", "text", "note"]);
    expect(field(profile, "note").missing).toBe(2);
    expect(field(profile, "note").missingRefs).toEqual(["a", "b"]);
  });

  it("[03-02-S30] counts 0 and false as values", () => {
    const zeros = profileFields([{ v: 0 }, { v: 0 }]);
    const falses = profileFields([{ v: false }, { v: false }]);

    expect(field(zeros, "v").missing).toBe(0);
    expect(field(falses, "v").missing).toBe(0);
  });

  it("[03-02-S31] counts empty arrays as missing", () => {
    expect(field(profileFields([{ v: [] }, { v: [] }]), "v").missing).toBe(2);
  });

  it("finds six missing of eight in the missing-values sample, by id", () => {
    const note = field(profileFields(records("missingValues")), "note");

    expect(note.missing).toBe(6);
    expect(note.missingRefs).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(note.present).toBe(2);
  });

  it("names missing records by row number when the dataset has no id column", () => {
    const rows = [{ text: "a" }, { text: "" }, { text: "c" }, {}, { text: null }];

    expect(field(profileFields(rows), "text").missingRefs).toEqual(["#2", "#4", "#5"]);
  });

  it("[03-02-S32] summarises a string-or-number column as mixed", () => {
    expect(field(profileFields(records("mixedType")), "value").type).toBe("mixed");
  });

  it("summarises each type, and an all-empty column as empty", () => {
    const profile = profileFields([
      { s: "a", n: 1, b: true, a: [1], o: { k: 1 }, e: null },
      { s: "b", n: 2, b: false, a: [2], o: { k: 2 }, e: "" },
    ]);

    expect(["s", "n", "b", "a", "o", "e"].map((column) => field(profile, column).type)).toEqual([
      "string",
      "number",
      "boolean",
      "array",
      "object",
      "empty",
    ]);
  });

  it("counts the records and the present values that make an output's coverage", () => {
    const profile = profileFields([{ label: "x" }, {}, { label: "y" }, { label: "" }]);

    expect(profile.total).toBe(4);
    expect(field(profile, "label").present).toBe(2);
  });
});

/** The summary within the budget; these small inputs always fit. */
function summarized(records: Parameters<typeof summarizeRecords>[0]): SourceSummary {
  const summary = summarizeRecords(records);
  if (summary === null) throw new Error("expected the records to fit the summary budget");
  return summary;
}

describe("summarizeRecords and mergeSummaries (the Worker's compact result)", () => {
  it("caps the missing references per column but keeps the full count", () => {
    const rows = Array.from({ length: MISSING_REFS_CAP + 30 }, () => ({ text: "" }));

    const summary = summarized(rows);
    const column = summary.fields.find(([name]) => name === "text")?.[1];

    expect(column?.missing).toBe(MISSING_REFS_CAP + 30);
    expect(column?.missingRefs).toHaveLength(MISSING_REFS_CAP);
    expect(summary.tableRows).toHaveLength(TABLE_ROWS);
    expect(summary.titleRows).toHaveLength(TITLE_ROWS);
    expect(summary.shapeRows).toHaveLength(SHAPE_ROWS);
  });

  it("merges files: counts add up and row numbers continue across files", () => {
    const first = summarized([{ text: "a" }, { text: "" }]);
    const second = summarized([{ text: "" }, { text: 3 }, { text: "c" }]);

    const merged = mergeSummaries([first, second]);
    const text = merged.profile.fields.get("text");

    expect(merged.profile.total).toBe(5);
    expect(text?.missing).toBe(2);
    expect(text?.missingRefs).toEqual(["#2", "#3"]);
    expect(text?.type).toBe("mixed");
    // The views take the first rows over the files in order.
    expect(merged.views.tableRows).toEqual([
      [["text", expect.objectContaining({ raw: "a" })]],
      [["text", expect.objectContaining({ raw: "" })]],
    ]);
    expect(merged.views.titleRows).toHaveLength(3);
    expect(merged.views.shapeRows).toHaveLength(5);
  });

  it("counts a column one file lacks as missing in every record of that file", () => {
    const first = summarized([{ id: "a", note: "n" }]);
    const second = summarized([{ id: "b" }, { id: "c" }]);

    const note = mergeSummaries([first, second]).profile.fields.get("note");

    expect(note?.missing).toBe(2);
    expect(note?.missingRefs).toEqual(["b", "c"]);
  });

  it("counts the empty lists of a column too, which stay missing", () => {
    const spans = [[], [[]], [null], {}, null, "", 0, []];

    const [column] = summarized(spans.map((value) => ({ spans: value }))).fields;

    expect(column?.[1]).toMatchObject({ present: 3, missing: 5, emptyLists: 2 });
    expect(column?.[1].types).toEqual(["array", "number"]);
  });

  it("adds the empty lists up over the files, none for a file without the column", () => {
    const merged = mergeSummaries([
      summarized([{ spans: [] }, { spans: [1] }]),
      summarized([{ spans: [] }, { spans: [] }]),
      summarized([{ text: "a" }]),
    ]);

    expect(merged.profile.fields.get("spans")).toMatchObject({
      present: 1,
      missing: 4,
      emptyLists: 3,
    });
    expect(merged.profile.fields.get("text")?.emptyLists).toBe(0);
  });

  it("keeps the object-array columns any file has", () => {
    const merged = mergeSummaries([
      summarized([{ turns: "x" }]),
      summarized([{ turns: [{ text: "t" }] }]),
    ]);

    expect(merged.objectArrayColumns).toEqual(["turns"]);
  });
});

describe("outputCounts (an output's empty list is a value, spec 03-02 Q54)", () => {
  it("moves the empty lists from the missing records to those with a value", () => {
    const profile = field(profileFields([{ v: [] }, { v: [1] }, { v: null }, { v: [] }]), "v");

    expect([profile.present, profile.missing]).toEqual([1, 3]);
    expect(outputCounts(profile)).toEqual({ present: 3, missing: 1 });
  });

  it("is complete for a column of nothing but empty lists", () => {
    expect(outputCounts(field(profileFields([{ v: [] }, { v: [] }]), "v"))).toEqual({
      present: 2,
      missing: 0,
    });
  });

  it("names the columns that have a value in every record as an output", () => {
    const profile = profileFields([
      { whole: 0, lists: [], gap: "a" },
      { whole: false, lists: [1], gap: null },
    ]);

    expect([...completeColumns(profile)]).toEqual(["whole", "lists"]);
    expect(completeColumns(null).size).toBe(0);
  });
});
