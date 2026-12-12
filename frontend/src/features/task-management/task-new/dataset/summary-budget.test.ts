/**
 * One file's summary has a total budget (task-new-basics design D2; Codex
 * fifth review): the Worker fits the views into it in a fixed order and the
 * page refuses a summary over it.
 */
import { describe, expect, it } from "vitest";

import { analyzeDatasetText } from "./analyze-dataset";
import { summarizeRecords } from "./field-profile";
import { MAX_COLUMNS, MAX_NAME } from "./worker-messages";
import { PREVIEW_TURNS_MAX, type FirstRecordCell } from "./record-views";
import {
  FIRST_RECORD_BUDGET,
  SUMMARY_BUDGET,
  payloadWeight,
  summaryWeight,
} from "./summary-budget";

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
    // Step two's first-record view comes last, so leave it out of the arithmetic.
    const full = summarizeRecords(records, SUMMARY_BUDGET, false);
    if (full === null) throw new Error("expected a summary");
    const textWeight = full.titleRows
      .flatMap((row) => row.cells)
      .reduce((sum, [, cell]) => sum + payloadWeight(cell.text) + payloadWeight(cell.turns) - 1, 0);
    const shapeRow = payloadWeight(full.shapeRows[0]);

    const fitted = summarizeRecords(records, summaryWeight(full) - textWeight - shapeRow * 5);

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

/** The summary without `firstRecord`, serialized, to compare step one's outputs. */
function stepOne(summary: unknown): string {
  if (typeof summary !== "object" || summary === null) return JSON.stringify(summary);
  return JSON.stringify(
    Object.fromEntries(Object.entries(summary).filter(([key]) => key !== "firstRecord")),
  );
}

function cellKinds(cells: readonly FirstRecordCell[] | undefined): string[] {
  return (cells ?? []).map((cell) => cell.kind);
}

/** A dialogue of `turns` turns, each `length` characters. */
function dialogue(turns: number, length: number): { text: string; speaker: string }[] {
  return Array.from({ length: turns }, (_, i) => ({
    text: `${String(i)}${"話".repeat(length)}`,
    speaker: i % 2 === 0 ? "A" : "B",
  }));
}

describe("firstRecord within the budget (task-new-output-settings design D4)", () => {
  it("1. keeps a file whose essentials just fit readable: no room leaves cells omitted, or no view at all", () => {
    const records = wide(2, 200, 300);
    const without = summarizeRecords(records, SUMMARY_BUDGET, false);
    if (without === null) throw new Error("expected a summary");
    const essentials = summaryWeight({ ...without, titleRows: [], shapeRows: [] });

    // Exactly the essentials: still readable, and no room for even the skeleton.
    const tight = summarizeRecords(records, essentials);
    expect(tight).not.toBeNull();
    expect(tight?.firstRecord).toBeNull();
    expect(summarizeRecords(records, essentials - 1)).toBeNull();

    // Room for steps two to four and the skeleton, but only a few cells.
    const skeleton =
      "firstRecord".length +
      payloadWeight({ cells: Array.from({ length: 200 }, () => ({ kind: "omitted" })) });
    const some = summarizeRecords(records, summaryWeight(without) + skeleton + 1_000);
    const kinds = cellKinds(some?.firstRecord?.cells);
    expect(kinds).toHaveLength(200);
    expect(kinds[0]).toBe("text");
    expect(kinds.at(-1)).toBe("omitted");
    expect(kinds).not.toContain("empty");
    expect(summaryWeight(some)).toBeLessThanOrEqual(summaryWeight(without) + skeleton + 1_000);
  });

  it("2. with room to spare, gives every cell and the first 50 turns with the true count", () => {
    const records = [
      { id: "r1", text: "原文", turns: dialogue(80, 20), meta: { a: 1 }, none: null },
      { id: "r2", text: "第二筆", turns: dialogue(2, 5), meta: { a: 2 }, none: null },
    ];

    const summary = summarizeRecords(records);

    const cells = summary?.firstRecord?.cells ?? [];
    expect(summary?.columns).toEqual(["id", "text", "turns", "meta", "none"]);
    expect(cellKinds(cells)).toEqual(["text", "text", "raw", "raw", "empty"]);
    const turns = cells[2]?.kind === "raw" ? cells[2].turns : null;
    expect(turns?.count).toBe(80);
    expect(turns?.turns).toHaveLength(PREVIEW_TURNS_MAX);
    expect(turns?.truncated).toBe(false);
  });

  it("3. with room for only part of a dialogue, cuts at a whole turn and keeps the count", () => {
    const records = [{ turns: dialogue(40, 400) }, { turns: dialogue(1, 1) }];
    const without = summarizeRecords(records, SUMMARY_BUDGET, false);
    const full = summarizeRecords(records);
    if (without === null || full === null) throw new Error("expected summaries");
    const room = summaryWeight(full) - summaryWeight(without);

    const cut = summarizeRecords(records, summaryWeight(without) + Math.floor(room / 2));

    const [cell] = cut?.firstRecord?.cells ?? [];
    const turns = cell?.kind === "raw" ? cell.turns : null;
    expect(turns?.count).toBe(40);
    expect(turns?.truncated).toBe(true);
    expect(turns?.turns.length).toBeGreaterThan(0);
    expect(turns?.turns.length).toBeLessThan(40);
    for (const turn of turns?.turns ?? []) expect(turn).toHaveLength(2);
  });

  it("caps the view at FIRST_RECORD_BUDGET even when the summary has room", () => {
    const first = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`c${String(i)}`, dialogue(50, 400)]),
    );
    const records = [first, { c0: [] }];

    const summary = summarizeRecords(records);

    expect(summary).not.toBeNull();
    expect(summaryWeight(summary)).toBeLessThan(SUMMARY_BUDGET - 2_000_000);
    expect(payloadWeight(summary?.firstRecord) + "firstRecord".length).toBeLessThanOrEqual(
      FIRST_RECORD_BUDGET,
    );
    const cells = summary?.firstRecord?.cells ?? [];
    expect(cellKinds(cells).every((kind) => kind === "raw")).toBe(true);
    const last = cells.at(-1);
    expect(last?.kind === "raw" ? last.turns : "no turns").toBeNull();
    const cut = cells.find((cell) => cell.kind === "raw" && cell.turns?.truncated === true);
    expect(cut).toBeDefined();
  });

  it("4. leaves step one byte-identical on the widest file #759 can read, with and without firstRecord", () => {
    const widest = widestReadable();
    const without = summarizeRecords(widest, SUMMARY_BUDGET, false);
    const withView = summarizeRecords(widest, SUMMARY_BUDGET);
    if (without === null || withView === null) throw new Error("expected summaries");
    // The essentials just fit: a column name one character longer would not.
    expect(summaryWeight({ ...without, titleRows: [], shapeRows: [] })).toBeGreaterThan(
      SUMMARY_BUDGET - 5_000,
    );
    expect(summarizeRecords(widestReadable(1), SUMMARY_BUDGET, false)).toBeNull();

    expect(stepOne(withView)).toBe(stepOne(without));
    expect(summaryWeight(withView)).toBeLessThanOrEqual(SUMMARY_BUDGET);
  });

  it("4. also leaves step one byte-identical where the list-title texts are filled part way", () => {
    const records = wide(3, 1_000, 3_000);
    for (const budget of [SUMMARY_BUDGET, SUMMARY_BUDGET - 1_000_000]) {
      const withView = summarizeRecords(records, budget);
      const withoutView = summarizeRecords(records, budget, false);
      const texts = withoutView?.titleRows.flatMap((row) => row.cells.map(([, cell]) => cell.text));
      expect(texts?.[0]).not.toBe("");
      expect(stepOne(withView)).toBe(stepOne(withoutView));
      expect(summaryWeight(withView)).toBeLessThanOrEqual(budget);
    }
  });
});

/** Three records of `MAX_COLUMNS` columns whose names are padded until the essentials just fit. */
function widestReadable(extra = 0): Record<string, string>[] {
  const build = (padding: number) =>
    Array.from({ length: 3 }, (_, row) =>
      Object.fromEntries(
        Array.from({ length: MAX_COLUMNS }, (_, column) => [
          `${String(column).padStart(4, "0")}${"n".repeat(padding)}`,
          `${String(row)}${"字".repeat(1_000)}`,
        ]),
      ),
    );
  let low = 0;
  let high = MAX_NAME - 4;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (summarizeRecords(build(middle), SUMMARY_BUDGET, false) === null) high = middle - 1;
    else low = middle;
  }
  return build(low + extra);
}
