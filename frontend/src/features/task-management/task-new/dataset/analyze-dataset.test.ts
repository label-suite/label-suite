/**
 * The Worker's compact result (task-new-basics design D2; Codex review of
 * 714ed48b): candidates with counts, the summarized source and its summary;
 * never the parsed file.
 */
import { describe, expect, it } from "vitest";

import {
  PREVIEW_PAGE_CHARACTERS,
  analyzeDatasetBytes,
  analyzeDatasetText,
  previewDatasetPage,
} from "./analyze-dataset";
import { datasetSample } from "./dataset-samples.test-helper";
import { decodeDatasetText, type AppendContext } from "./record-source";

const FIRST_FILE = { append: null, sourcePath: null };

function text(name: Parameters<typeof datasetSample>[0]): string {
  const decoded = decodeDatasetText(datasetSample(name).bytes);
  if (!decoded.ok) throw new Error("does not decode");
  return decoded.text;
}

describe("analyzeDatasetBytes", () => {
  it("returns the candidates, the best source and its summary, and nothing of the parsed file", () => {
    const outcome = analyzeDatasetBytes(datasetSample("nestedTwoSources").bytes, FIRST_FILE);
    if (outcome.status !== "accepted") throw new Error("not accepted");

    expect(Object.keys(outcome.summary).sort()).toEqual(["candidates", "source", "sourcePath"]);
    expect(outcome.summary.candidates.map((candidate) => candidate.count)).toEqual([3, 2]);
    expect(outcome.summary.sourcePath).toEqual(["train"]);
    expect(outcome.summary.source?.count).toBe(3);
    expect(outcome.summary.source?.columns).toEqual(["id", "text", "label"]);
  });

  it("summarizes the source asked for", () => {
    const outcome = analyzeDatasetBytes(datasetSample("nestedTwoSources").bytes, {
      append: null,
      sourcePath: ["test"],
    });

    expect(outcome.status === "accepted" && outcome.summary.source?.count).toBe(2);
  });

  it("gives no summary for a source the file has no records under", () => {
    const outcome = analyzeDatasetBytes(datasetSample("twoRecords").bytes, {
      append: null,
      sourcePath: ["test"],
    });

    expect(outcome.status === "accepted" && outcome.summary.source).toBeNull();
  });

  it("超過資料集上限時擋下那一個檔案: says which limit the file is over, before comparing its columns", () => {
    const limits = { maxColumns: 2, maxRecordBytes: 20 };
    const run = (value: unknown, append: AppendContext | null = null) =>
      analyzeDatasetText(JSON.stringify(value), { append, sourcePath: null, limits });

    expect(run([{ a: 1, b: 2, c: 3 }], { sourcePath: [], columns: ["a"] })).toEqual({
      status: "blocked",
      reason: "columnLimit",
    });
    expect(run([{ a: 1 }, 5, { a: 2 }, { a: 3 }, { a: 4 }, { a: "x".repeat(20) }])).toEqual({
      status: "blocked",
      reason: "recordSize",
      n: 6,
    });
    expect(run([{ a: 1, b: 2 }]).status).toBe("accepted");
  });

  it("keeps the BOM and Big5 behaviour", () => {
    expect(analyzeDatasetBytes(datasetSample("bom").bytes, FIRST_FILE).status).toBe("accepted");
    expect(analyzeDatasetBytes(datasetSample("big5").bytes, FIRST_FILE)).toEqual({
      status: "blocked",
      reason: "encoding",
    });
  });
});

describe("previewDatasetPage", () => {
  it("shows the record of the current source, falling back to the raw root", () => {
    expect(previewDatasetPage(text("nestedTwoSources"), ["test"], 0)).toEqual({
      text: JSON.stringify({ id: 4, text: "測試 4", label: "neg" }, null, 2),
      index: 0,
      count: 1,
    });
    expect(previewDatasetPage(text("noRecords"), null, 0)?.text).toBe(
      JSON.stringify({ title: "x", count: 3 }, null, 2),
    );
  });

  it("shows one column's whole first value under the current source", () => {
    const turns = [{ text: "hi" }, { text: "yo" }];
    const source = JSON.stringify({ rows: [{ id: 1, turns }], other: [{ turns: "no" }] });

    expect(previewDatasetPage(source, ["rows"], 0, undefined, "turns")).toEqual({
      text: JSON.stringify(turns, null, 2),
      index: 0,
      count: 1,
    });
    // Neither a column the record lacks nor the object's built-in has a value to show.
    expect(previewDatasetPage(source, ["rows"], 0, undefined, "missing")).toBeNull();
    expect(previewDatasetPage(source, ["rows"], 0, undefined, "constructor")).toBeNull();
    expect(previewDatasetPage(source, ["gone"], 0, undefined, "turns")).toBeNull();
  });

  it("cuts the whole record's JSON into fixed pages that join back to every character", () => {
    const record = { text: "x".repeat(25) };
    const json = JSON.stringify(record, null, 2);
    const source = JSON.stringify([record]);
    const count = previewDatasetPage(source, null, 0, 10)?.count ?? 0;
    const pages = Array.from({ length: count }, (_, index) =>
      previewDatasetPage(source, null, index, 10),
    );

    expect(count).toBe(Math.ceil(json.length / 10));
    expect(pages.map((page) => page?.text).join("")).toBe(json);
    expect(pages.map((page) => page?.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it("never splits a surrogate pair between pages", () => {
    const source = JSON.stringify([{ t: "😀".repeat(20) }]);
    const json = JSON.stringify({ t: "😀".repeat(20) }, null, 2);
    const count = previewDatasetPage(source, null, 0, 7)?.count ?? 0;
    const pages = Array.from({ length: count }, (_, index) =>
      previewDatasetPage(source, null, index, 7),
    );

    expect(pages.map((page) => page?.text).join("")).toBe(json);
    for (const page of pages) expect(page?.text).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  });

  it("keeps every page within the size when only a start, not the next end, would split a pair", () => {
    // `{\n  "t": "` is 10 characters, so with pages of 11 the first page would
    // end inside the first emoji while the second page's end (22) would not.
    const value = { t: "😀".repeat(30) };
    const source = JSON.stringify([value]);
    const json = JSON.stringify(value, null, 2);
    const count = previewDatasetPage(source, null, 0, 11)?.count ?? 0;
    const pages = Array.from({ length: count }, (_, index) =>
      previewDatasetPage(source, null, index, 11),
    );

    for (const page of pages) expect(page?.text.length).toBeLessThanOrEqual(11);
    expect(pages.map((page) => page?.text).join("")).toBe(json);
    for (const page of pages) expect(page?.text).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  });

  it("gives null for a page past the end or text that does not parse", () => {
    expect(previewDatasetPage(text("nestedTwoSources"), null, 5)).toBeNull();
    expect(previewDatasetPage("{", null, 0)).toBeNull();
  });

  it("pages at a million characters by default", () => {
    expect(PREVIEW_PAGE_CHARACTERS).toBe(1_000_000);
  });
});
