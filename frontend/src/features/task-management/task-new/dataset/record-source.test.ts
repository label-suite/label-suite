/**
 * Reading a dataset file's bytes and finding its record sources
 * (task-new-basics design D2; system-design §前端檢查的順序與規則 1–3; spec
 * task-creation 「資料列來源」「不合格的檔案逐檔擋下」). Samples are built in
 * memory by the sample builder; no file is read.
 */
import { describe, expect, it } from "vitest";

import { datasetSample, type CaseName } from "./dataset-samples.test-helper";
import { analyzeDatasetBytes } from "./analyze-dataset";
import {
  decodeDatasetText,
  extractRecords,
  findRecordSources,
  parseDatasetText,
  previewRecord,
  sourceKey,
  sourceLabel,
  type RecordSourceCandidate,
} from "./record-source";

/** A sample's parsed root and its record sources. */
function accepted(name: CaseName): { root: unknown; candidates: RecordSourceCandidate[] } {
  const decoded = decodeDatasetText(datasetSample(name).bytes);
  if (!decoded.ok) throw new Error(`${name} does not decode`);
  const parsed = parseDatasetText(decoded.text);
  if (!parsed.ok) throw new Error(`${name} does not parse`);
  return { root: parsed.root, candidates: findRecordSources(parsed.root) };
}

const FIRST_FILE = { append: null, sourcePath: null };

describe("decodeDatasetText", () => {
  it("帶 BOM 或含替代字元的 UTF-8 照常接受: strips the BOM and keeps U+FFFD", () => {
    const bom = decodeDatasetText(datasetSample("bom").bytes);
    const replacement = decodeDatasetText(datasetSample("replacementChar").bytes);

    expect(bom.ok && bom.text.startsWith("[")).toBe(true);
    expect(replacement.ok && replacement.text.includes("�")).toBe(true);
  });

  it("[03-02-S181] reports an encoding error for the Big5 sample", () => {
    expect(decodeDatasetText(datasetSample("big5").bytes)).toEqual({ ok: false });
  });
});

describe("parseDatasetText", () => {
  it("[03-02-S11] falls back to one record per line, skipping blank lines", () => {
    const decoded = decodeDatasetText(datasetSample("jsonl").bytes);
    if (!decoded.ok) throw new Error("jsonl must decode");

    const parsed = parseDatasetText(decoded.text);

    expect(parsed.ok && Array.isArray(parsed.root) && parsed.root.length).toBe(3);
  });

  it("is not JSON when any non-blank line fails to parse", () => {
    expect(parseDatasetText('{"a":1}\nnot json\n')).toEqual({ ok: false });
    expect(parseDatasetText("")).toEqual({ ok: false });
  });
});

describe("findRecordSources", () => {
  it("[03-02-S15] finds no record source when the JSON holds no array of objects", () => {
    expect(accepted("noRecords").candidates).toEqual([]);
  });

  it("[03-02-S16] finds both candidate arrays with their counts, the larger first", () => {
    const { candidates } = accepted("nestedTwoSources");

    expect(candidates.map((candidate) => [sourceLabel(candidate.path), candidate.count])).toEqual([
      ["train", 3],
      ["test", 2],
    ]);
  });

  it("[03-02-S17] finds exactly one candidate when the whole JSON is one array", () => {
    const { candidates } = accepted("array");

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.count).toBe(5);
    expect(sourceLabel(candidates[0]?.path ?? [])).toBe("$");
  });

  it("finds arrays wrapped several levels deep, but not the arrays inside records", () => {
    const sources = findRecordSources({ data: { items: [{ a: 1, list: [{ b: 1 }] }, { a: 2 }] } });

    expect(sources.map((source) => sourceLabel(source.path))).toEqual(["data.items"]);
    expect(findRecordSources(accepted("dialogue").root)).toHaveLength(1);
  });

  it("gives each source a stable key", () => {
    expect(sourceKey(["train"])).not.toBe(sourceKey(["test"]));
    expect(sourceKey(["a", 0])).toBe(sourceKey(["a", 0]));
  });
});

describe("extractRecords", () => {
  it("換到 test 時指名取不出紀錄的檔案: returns null where a file has no records", () => {
    const withTest = accepted("nestedTwoSources");
    const withoutTest = accepted("twoRecords");

    expect(extractRecords(withTest.root, ["test"])).toHaveLength(2);
    expect(extractRecords(withoutTest.root, ["test"])).toBeNull();
  });
});

describe("analyzeDatasetBytes", () => {
  it("blocks the Big5 sample as an encoding problem before parsing", () => {
    expect(analyzeDatasetBytes(datasetSample("big5").bytes, FIRST_FILE)).toEqual({
      status: "blocked",
      reason: "encoding",
    });
  });

  it("blocks text that is not JSON", () => {
    const bytes = new TextEncoder().encode("hello\nworld");

    expect(analyzeDatasetBytes(bytes, FIRST_FILE)).toEqual({
      status: "blocked",
      reason: "notJson",
    });
  });

  it("[03-02-S18] 追加 differentColumns 判為欄位不同 under the current source", () => {
    const outcome = analyzeDatasetBytes(datasetSample("differentColumns").bytes, {
      sourcePath: null,
      append: { sourcePath: [], columns: ["id", "text"] },
    });

    expect(outcome).toEqual({ status: "blocked", reason: "columns" });
  });

  it("accepts an appended file with the same columns under the current source", () => {
    const outcome = analyzeDatasetBytes(datasetSample("twoRecords").bytes, {
      sourcePath: null,
      append: { sourcePath: [], columns: ["text", "id"] },
    });

    expect(outcome.status).toBe("accepted");
  });

  it("blocks an appended file that has no records under the current source", () => {
    const outcome = analyzeDatasetBytes(datasetSample("twoRecords").bytes, {
      sourcePath: null,
      append: { sourcePath: ["train"], columns: ["id", "text"] },
    });

    expect(outcome).toEqual({ status: "blocked", reason: "columns" });
  });
});

describe("previewRecord", () => {
  it("shows the first record under the current source", () => {
    const dataset = accepted("nestedTwoSources");

    expect(previewRecord(dataset.root, dataset.candidates, ["test"])).toEqual({
      id: 4,
      text: "測試 4",
      label: "neg",
    });
  });

  it("falls back to the file's own best source, then to the raw root", () => {
    const two = accepted("twoRecords");
    expect(previewRecord(two.root, two.candidates, ["data", "items"])).toEqual({
      id: 1,
      text: "first",
    });
    const none = accepted("noRecords");
    expect(previewRecord(none.root, none.candidates, ["data", "items"])).toEqual({
      title: "x",
      count: 3,
    });
  });
});
