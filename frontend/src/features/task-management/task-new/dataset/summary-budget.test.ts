/**
 * One file's summary has a total budget (task-new-basics design D2; Codex
 * fifth review): the Worker fits the views into it in a fixed order and the
 * page refuses a summary over it.
 */
import { describe, expect, it } from "vitest";

import { analyzeDatasetText } from "./analyze-dataset";
import { summarizeRecords } from "./field-profile";
import { SUMMARY_BUDGET, payloadWeight } from "./summary-budget";

/** `rows` records of `columns` columns, each a string of `length` characters. */
function wide(rows: number, columns: number, length: number): Record<string, string>[] {
  return Array.from({ length: rows }, (_, row) =>
    Object.fromEntries(
      Array.from({ length: columns }, (_, column) => [
        `c${String(column)}`,
        `${String(row)}${"字".repeat(length)}`,
      ]),
    ),
  );
}

describe("payloadWeight", () => {
  it("counts every character and every element", () => {
    // object 1 + "a" 1 + "xy" 2 + "b" 1 + array 1 + 1 + null 1
    expect(payloadWeight({ a: "xy", b: [1, null] })).toBe(8);
  });
});

describe("summarizeRecords within the budget", () => {
  it("keeps a wide dataset of long strings readable, dropping list-title texts past the budget", () => {
    const records = wide(3, 1_000, 3_000);

    const summary = summarizeRecords(records);

    expect(summary).not.toBeNull();
    if (summary === null) return;
    expect(payloadWeight(summary)).toBeLessThanOrEqual(SUMMARY_BUDGET);
    // Essentials whole: the table's two rows have every column.
    expect(summary.tableRows.map((row) => row.length)).toEqual([1_000, 1_000]);
    // Every title row keeps its chosen titles; auto texts fill in order, then stop.
    expect(summary.titleRows.map((row) => row.cells.length)).toEqual([1_000, 1_000, 1_000]);
    const texts = summary.titleRows.flatMap((row) => row.cells.map(([, cell]) => cell.text));
    expect(texts[0]).not.toBe("");
    expect(texts.at(-1)).toBe("");
    const firstDropped = texts.indexOf("");
    expect(texts.slice(firstDropped).every((text) => text === "")).toBe(true);
    expect(summary.shapeRows).toHaveLength(3);
  });

  it("drops dialogue shapes after the list-title texts, keeping whole rows in order", () => {
    const records = wide(20, 50, 10);
    const full = summarizeRecords(records);
    if (full === null) throw new Error("expected a summary");
    const textWeight = full.titleRows
      .flatMap((row) => row.cells)
      .reduce((sum, [, cell]) => sum + payloadWeight(cell.text) + payloadWeight(cell.turns) - 1, 0);
    const shapeRow = payloadWeight(full.shapeRows[0]);

    const fitted = summarizeRecords(records, payloadWeight(full) - textWeight - shapeRow * 5);

    expect(
      fitted?.titleRows.flatMap((row) => row.cells).every(([, cell]) => cell.text === ""),
    ).toBe(true);
    expect(fitted?.shapeRows).toEqual(full.shapeRows.slice(0, 15));
    expect(fitted?.tableRows).toEqual(full.tableRows);
  });

  it("gives no summary when the profile and the table rows alone exceed the budget", () => {
    expect(summarizeRecords(wide(2, 100, 10), 1_000)).toBeNull();
  });

  it("blocks such a file as unreadable", () => {
    const text = JSON.stringify(wide(2, 100, 10));

    expect(analyzeDatasetText(text, { append: null, sourcePath: null }, 1_000)).toEqual({
      status: "blocked",
      reason: "unreadable",
    });
  });

  it("counts the candidates and source path in the budget: too heavy together is unreadable", () => {
    // 100 record sources, each under a 1,000-character key.
    const root = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [
        `${String(index).padStart(3, "0")}${"k".repeat(997)}`,
        [{ a: "x" }, { a: "y" }],
      ]),
    );
    const text = JSON.stringify(root);
    const request = { append: null, sourcePath: null };
    const roomy = analyzeDatasetText(text, request);
    if (roomy.status !== "accepted" || roomy.summary.source === null) {
      throw new Error("expected an accepted summary");
    }
    const sourceOnly = payloadWeight(roomy.summary.source);
    expect(payloadWeight(roomy.summary)).toBeGreaterThan(sourceOnly + 100_000);

    // The source alone fits this budget; with the candidates it does not.
    expect(analyzeDatasetText(text, request, sourceOnly + 10)).toEqual({
      status: "blocked",
      reason: "unreadable",
    });
    for (const budget of [payloadWeight(roomy.summary), payloadWeight(roomy.summary) - 5]) {
      const fitted = analyzeDatasetText(text, request, budget);
      expect(fitted.status === "accepted" && payloadWeight(fitted.summary)).toBeLessThanOrEqual(
        budget,
      );
    }
  });
});
