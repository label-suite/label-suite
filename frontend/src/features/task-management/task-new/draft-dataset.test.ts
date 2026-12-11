/**
 * The merged dataset (task-new-basics design D2): every read file under the
 * chosen source, in file order. A real 200 MB file holds hundreds of thousands
 * of records, so merging must not pass them as call arguments.
 */
import { describe, expect, it } from "vitest";

import { deriveDataset, type ReadFile } from "./draft-dataset";
import { findRecordSources } from "./dataset/record-source";

function file(name: string, count: number): ReadFile {
  const root = Array.from({ length: count }, (_, index) => ({ id: index, text: "t" }));
  return { name, dataset: { root, candidates: findRecordSources(root) } };
}

describe("deriveDataset", () => {
  it("merges the files' records in file order and counts them per source", () => {
    const merged = deriveDataset([file("a.json", 2), file("b.json", 3)], []);

    expect(merged.records).toHaveLength(5);
    expect(merged.candidates).toEqual([expect.objectContaining({ count: 5 })]);
    expect(merged.profile?.total).toBe(5);
  });

  it("merges a file of 400,000 records without exceeding the call stack", () => {
    const merged = deriveDataset([file("big.json", 400_000)], []);

    expect(merged.records).toHaveLength(400_000);
  });
});
