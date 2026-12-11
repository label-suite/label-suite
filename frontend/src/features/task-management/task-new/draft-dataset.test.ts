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
