/**
 * The Worker's compact result (task-new-basics design D2; Codex review of
 * 714ed48b): candidates with counts, the summarized source and its summary;
 * never the parsed file.
 */
import { describe, expect, it } from "vitest";

import {
  PREVIEW_MAX_CHARACTERS,
  analyzeDatasetBytes,
  previewDatasetText,
  previewJson,
} from "./analyze-dataset";
import { datasetSample } from "./dataset-samples.test-helper";
import { decodeDatasetText } from "./record-source";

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

  it("keeps the BOM and Big5 behaviour", () => {
    expect(analyzeDatasetBytes(datasetSample("bom").bytes, FIRST_FILE).status).toBe("accepted");
    expect(analyzeDatasetBytes(datasetSample("big5").bytes, FIRST_FILE)).toEqual({
      status: "blocked",
      reason: "encoding",
    });
  });
});

describe("previewDatasetText", () => {
  it("shows the record of the current source, falling back to the raw root", () => {
    expect(previewDatasetText(text("nestedTwoSources"), ["test"])).toBe(
      JSON.stringify({ id: 4, text: "測試 4", label: "neg" }, null, 2),
    );
    expect(previewDatasetText(text("noRecords"), null)).toBe(
      JSON.stringify({ title: "x", count: 3 }, null, 2),
    );
  });

  it("cuts an enormous record at the limit", () => {
    const shown = previewJson({ text: "x".repeat(PREVIEW_MAX_CHARACTERS) });

    expect(shown).toHaveLength(PREVIEW_MAX_CHARACTERS + 1);
    expect(shown.endsWith("…")).toBe(true);
  });
});
