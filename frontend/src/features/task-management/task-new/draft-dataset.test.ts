/**
 * The merged dataset (task-new-basics design D2, revised): merged from the
 * files' compact summaries, never from their records.
 */
import { describe, expect, it } from "vitest";

import { summarizeRecords } from "./dataset/field-profile";
import { findRecordSources, sourceKey } from "./dataset/record-source";
import { deriveDataset, type ReadFile } from "./draft-dataset";

function file(name: string, count: number): ReadFile {
  const records = Array.from({ length: count }, (_, index) => ({ id: index, text: "t" }));
  return {
    name,
    candidates: findRecordSources(records),
    summaries: new Map([[sourceKey([]), summarizeRecords(records)]]),
  };
}

describe("deriveDataset", () => {
  it("merges the files' summaries in file order and counts them per source", () => {
    const merged = deriveDataset([file("a.json", 2), file("b.json", 3)], []);

    expect(merged.complete).toBe(true);
    expect(merged.views.shapeRows).toHaveLength(5);
    expect(merged.candidates).toEqual([expect.objectContaining({ count: 5 })]);
    expect(merged.profile?.total).toBe(5);
  });

  it("merges a file of 400,000 records from its summary, holding only bounded views", () => {
    const merged = deriveDataset([file("big.json", 400_000)], []);

    expect(merged.profile?.total).toBe(400_000);
    expect(merged.views.tableRows).toHaveLength(2);
    expect(merged.views.titleRows).toHaveLength(3);
    expect(merged.views.shapeRows).toHaveLength(20);
  });

  it("is not complete while a file lacks a summary for the source", () => {
    const merged = deriveDataset([file("a.json", 2)], ["test"]);

    expect(merged.complete).toBe(false);
    expect(merged.profile).toBeNull();
  });
});

describe("deriveDataset: step two's first record (task-new-output-settings design D4)", () => {
  function recordsFile(name: string, root: Record<string, Record<string, unknown>[]>): ReadFile {
    const candidates = findRecordSources(root);
    return {
      name,
      candidates,
      summaries: new Map(
        candidates.map((candidate) => {
          const records = root[String(candidate.path[0])] ?? [];
          return [sourceKey(candidate.path), summarizeRecords(records)];
        }),
      ),
    };
  }

  it("takes the first file that gives records, with that file's columns", () => {
    const empty: ReadFile = {
      name: "empty.json",
      candidates: findRecordSources([]),
      summaries: new Map([[sourceKey([]), summarizeRecords([])]]),
    };
    const second: ReadFile = {
      name: "b.json",
      candidates: findRecordSources([{ text: "第一筆", extra: 1 }]),
      summaries: new Map([[sourceKey([]), summarizeRecords([{ text: "第一筆", extra: 1 }])]]),
    };

    const merged = deriveDataset([empty, second, file("c.json", 2)], []);

    expect(merged.firstRecord?.columns).toEqual(["text", "extra"]);
    expect(merged.firstRecord?.view?.cells[0]).toEqual({
      kind: "text",
      text: "第一筆",
      length: 3,
      truncated: false,
    });
  });

  it("follows the chosen record source", () => {
    const both = recordsFile("both.json", {
      train: [{ text: "訓練一" }, { text: "訓練二" }],
      test: [{ text: "測試一" }, { text: "測試二" }],
    });

    const first = (path: string) => {
      const cell = deriveDataset([both], [path]).firstRecord?.view?.cells[0];
      return cell?.kind === "text" ? cell.text : null;
    };

    expect(first("train")).toBe("訓練一");
    expect(first("test")).toBe("測試一");
  });

  it("has no first record before any record", () => {
    expect(deriveDataset([], null).firstRecord).toBeNull();
    expect(deriveDataset([file("a.json", 2)], ["test"]).firstRecord).toBeNull();
  });
});
