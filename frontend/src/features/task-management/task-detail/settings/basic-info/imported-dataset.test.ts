/**
 * The imported files as the field preview reads them (dataset-classify
 * api-contract §getTaskDataset 「給畫面的規則」): one more summary beside the new
 * files', of the files that stay.
 */
import { describe, expect, it } from "vitest";

import { datasetData } from "../settings-fixtures.test-helper";
import { importedSummary } from "./imported-dataset";

const MISSING = {
  name: "channel",
  types: ["string" as const],
  presentCount: 1696,
  missingCount: 2,
  emptyListCount: 1,
  missingRecords: [
    { sourceOrdinal: 1, rowNo: 42, recordId: "c-042", isEmptyList: true },
    { sourceOrdinal: 2, rowNo: 7, recordId: null, isEmptyList: false },
  ],
};

describe("importedSummary", () => {
  it("gives the counts, the columns in order and the first records", () => {
    const summary = importedSummary(datasetData({ columns: [MISSING] }), [1, 2]);

    expect(summary?.summary.count).toBe(1698);
    expect(summary?.summary.columns).toEqual(["channel"]);
    expect(summary?.summary.fields).toEqual([
      [
        "channel",
        // A record without a public id is named by its row in the whole dataset.
        {
          types: ["string"],
          present: 1696,
          missing: 2,
          emptyLists: 1,
          missingRefs: [{ id: "c-042" }, { row: 1205 }],
        },
      ],
    ]);
    expect(summary?.summary.tableRows).toHaveLength(2);
    expect(summary?.summary.titleRows.map((row) => row.id)).toEqual(["c-1", "c-2", "c-3"]);
    expect(summary?.files).toEqual([
      { name: "complaints.json", size: 482_133 },
      { name: "refunds.json", size: 2048 },
    ]);
  });

  it("keeps the shape of the turns without any text", () => {
    const fields = [{ name: "text", isText: true, isTurnId: true, isScalar: true, isFilled: true }];
    const summary = importedSummary(
      datasetData({
        columns: [{ ...MISSING, name: "turns" }],
        threadShapes: [{ columns: [{ name: "turns", fields }] }],
      }),
      [1, 2],
    );

    expect(summary?.summary.shapeRows).toEqual([
      [["turns", { keys: [["text", { text: true, turnId: true, scalar: true, filled: true }]] }]],
    ]);
    expect(summary?.summary.objectArrayColumns).toEqual(["turns"]);
  });

  it("counts only the files that stay", () => {
    const summary = importedSummary(datasetData({ columns: [MISSING] }), [2]);

    expect(summary?.summary.count).toBe(500);
    // Both missing records are named, so what is left is exact.
    expect(summary?.summary.fields[0]?.[1]).toMatchObject({
      present: 499,
      missing: 1,
      missingRefs: [{ row: 7 }],
    });
    expect(summary?.partial.size).toBe(0);
    // The first records and the shapes are all of the file that went.
    expect(summary?.summary.tableRows).toEqual([]);
    expect(summary?.summary.shapeRows).toEqual([]);
  });

  it.each([
    ["the second", [1], 1],
    ["the first", [2], 0],
  ])(
    "移除一個檔案後重新算: without %s file only the empty lists that stay count",
    (_name, kept, left) => {
      const summary = importedSummary(datasetData({ columns: [MISSING] }), kept);

      expect(summary?.summary.fields[0]?.[1]).toMatchObject({ missing: 1, emptyLists: left });
      expect(summary?.partial.size).toBe(0);
    },
  );

  it("says a count is not known when the platform named too few of the missing records", () => {
    const summary = importedSummary(
      datasetData({ columns: [{ ...MISSING, missingCount: 90 }] }),
      [2],
    );

    expect([...(summary?.partial ?? [])]).toEqual(["channel"]);
  });

  it("is null once no imported file stays", () => {
    expect(importedSummary(datasetData(), [])).toBeNull();
  });
});
