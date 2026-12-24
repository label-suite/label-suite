/**
 * What the page accepts from a dataset Worker (task-new-basics design D2;
 * Codex re-review of d92b92be): exact shapes, no key beyond the schema, and
 * every list and string within its cap. Anything else is unreadable.
 */
import { describe, expect, it } from "vitest";

import { analyzeDatasetBytes, PREVIEW_PAGE_CHARACTERS } from "./analyze-dataset";
import { MISSING_REFS_CAP } from "./field-profile";
import { datasetSamples } from "./dataset-samples.test-helper";
import {
  CELL_RAW_MAX,
  CELL_TEXT_MAX,
  PREVIEW_TEXT_MAX,
  PREVIEW_TURNS_MAX,
  PREVIEW_TURN_TEXT_MAX,
  REF_MAX,
  TITLE_TEXT_MAX,
} from "./record-views";
import { PREFILL_ERRORS_MAX, scanPrefill, type PrefillFileSummary } from "./prefill-scan";
import { SUMMARY_BUDGET, payloadWeight } from "./summary-budget";
import { MAX_CANDIDATES, MAX_COLUMNS, readWorkerMessage } from "./worker-messages";

const REQUEST = 3;

function result(outcome: unknown): unknown {
  return { type: "result", requestId: REQUEST, outcome };
}

/** A real accepted outcome, as the Worker builds it, to bend in each test. */
function accepted(records: unknown[] = [{ id: "a", text: "x", turns: [{ text: "hi" }] }]) {
  const bytes = new TextEncoder().encode(JSON.stringify(records));
  const outcome = analyzeDatasetBytes(bytes, { append: null, sourcePath: null });
  if (outcome.status !== "accepted" || outcome.summary.source === null) {
    throw new Error("expected an accepted outcome with a source");
  }
  return { outcome, summary: outcome.summary, source: outcome.summary.source };
}

describe("readWorkerMessage", () => {
  it("accepts what the Worker builds for every dataset sample", () => {
    for (const sample of datasetSamples()) {
      const outcome = analyzeDatasetBytes(sample.bytes, { append: null, sourcePath: null });
      expect(readWorkerMessage(result(outcome)), sample.fileName).not.toBeNull();
    }
  });

  it("accepts the small messages exactly as specified", () => {
    expect(readWorkerMessage({ type: "progress", requestId: 1, loaded: 5, total: 10 })).toEqual({
      type: "progress",
      requestId: 1,
      loaded: 5,
      total: 10,
    });
    expect(readWorkerMessage({ type: "analyzing", requestId: 1 })).not.toBeNull();
    expect(
      readWorkerMessage({
        type: "preview",
        requestId: 1,
        page: { text: "{}", index: 0, count: 1 },
      }),
    ).not.toBeNull();
    expect(readWorkerMessage({ type: "preview", requestId: 1, page: null })).not.toBeNull();
  });

  it("refuses a key beyond the schema at any level", () => {
    const { outcome, summary, source } = accepted();
    const [column, cell] = source.tableRows[0]?.[0] ?? ["", null];
    const bent = [
      { type: "analyzing", requestId: 1, extra: true },
      result({ ...outcome, extra: true }),
      result({ ...outcome, summary: { ...summary, root: [] } }),
      result({ ...outcome, summary: { ...summary, source: { ...source, records: [] } } }),
      result({
        ...outcome,
        summary: {
          ...summary,
          source: { ...source, tableRows: [[[column, { ...cell, value: "x" }]]] },
        },
      }),
      result({
        ...outcome,
        summary: {
          ...summary,
          candidates: summary.candidates.map((candidate) => ({ ...candidate, root: {} })),
        },
      }),
      { type: "preview", requestId: 1, page: { text: "", index: 0, count: 1, record: {} } },
    ];
    for (const message of bent) expect(readWorkerMessage(message)).toBeNull();
  });

  it.each([
    ["at most as many as are missing", { missing: 2, emptyLists: 2 }, true],
    ["more than are missing", { missing: 2, emptyLists: 3 }, false],
    ["below 0", { missing: 2, emptyLists: -1 }, false],
    ["left out", { missing: 2, emptyLists: undefined }, false],
  ])("takes a column's empty lists when they are %s", (_name, counts, kept) => {
    const { outcome, summary, source } = accepted();
    const [field] = source.fields;
    if (field === undefined) throw new Error("no field");
    const column = Object.fromEntries(
      Object.entries({ ...field[1], ...counts }).filter(([, value]) => value !== undefined),
    );
    const fields = [[field[0], column], ...source.fields.slice(1)];

    const message = readWorkerMessage(
      result({ ...outcome, summary: { ...summary, source: { ...source, fields } } }),
    );

    expect(message !== null).toBe(kept);
  });

  it("refuses lists and strings over their caps", () => {
    const { outcome, summary, source } = accepted();
    const withSource = (patch: Record<string, unknown>) =>
      result({ ...outcome, summary: { ...summary, source: { ...source, ...patch } } });
    const refs = Array.from({ length: MISSING_REFS_CAP + 1 }, (_, index) => ({ row: index + 1 }));
    const [field] = source.fields;
    const [column, cell] = source.tableRows[0]?.[0] ?? ["", null];
    const bent = [
      withSource({ firstRefs: refs }),
      withSource({ firstRefs: [{ id: "x".repeat(REF_MAX + 2) }] }),
      withSource({
        fields: field === undefined ? [] : [[field[0], { ...field[1], missingRefs: refs }]],
      }),
      withSource({ tableRows: [source.tableRows[0], source.tableRows[0], source.tableRows[0]] }),
      withSource({
        tableRows: [[[column, { ...cell, raw: "x".repeat(CELL_RAW_MAX + 1) }]]],
      }),
      withSource({
        columns: Array.from({ length: MAX_COLUMNS + 1 }, (_, index) => `c${String(index)}`),
      }),
      result({
        ...outcome,
        summary: {
          ...summary,
          candidates: Array.from({ length: MAX_CANDIDATES + 1 }, () => summary.candidates[0]),
        },
      }),
      {
        type: "preview",
        requestId: 1,
        page: { text: "x".repeat(PREVIEW_PAGE_CHARACTERS + 1), index: 0, count: 1 },
      },
      { type: "preview", requestId: 1, page: { text: "", index: 1, count: 1 } },
      { type: "progress", requestId: 1, loaded: -1, total: 10 },
    ];
    for (const message of bent) expect(readWorkerMessage(message)).toBeNull();
  });

  it("carries the label settings' first record, and accepts it null", () => {
    const { outcome, summary, source } = accepted();
    expect(source.firstRecord?.cells).toHaveLength(source.columns.length);

    const message = readWorkerMessage(result(outcome));
    expect(
      message?.type === "result" && message.outcome.status === "accepted"
        ? message.outcome.summary.source?.firstRecord
        : undefined,
    ).toEqual(source.firstRecord);
    expect(
      readWorkerMessage(
        result({ ...outcome, summary: { ...summary, source: { ...source, firstRecord: null } } }),
      ),
    ).not.toBeNull();
  });

  it.each([
    ["有表情符號的短文字照樣讀得出來", "\u{1F600}好", 2, true],
    ["a length below the text's characters", "\u{1F600}好", 1, false],
  ])("measures a preview text in characters: %s", (_name, text, length, kept) => {
    const { outcome, summary, source } = accepted();
    const cells = [
      { kind: "text", text, length, truncated: false },
      ...(source.firstRecord?.cells.slice(1) ?? []),
    ];

    const message = readWorkerMessage(
      result({
        ...outcome,
        summary: { ...summary, source: { ...source, firstRecord: { cells } } },
      }),
    );

    expect(message !== null).toBe(kept);
  });

  it("refuses a summary without firstRecord or with a first record of the wrong shape", () => {
    const { outcome, summary, source } = accepted();
    const withoutView = Object.fromEntries(
      Object.entries(source).filter(([key]) => key !== "firstRecord"),
    );
    const withView = (firstRecord: unknown) =>
      result({ ...outcome, summary: { ...summary, source: { ...source, firstRecord } } });
    const cells = source.firstRecord?.cells ?? [];
    const turnsCell = (turns: unknown) => ({
      kind: "raw",
      json: "[]",
      length: 2,
      truncated: false,
      turns,
    });
    const swap = (cell: unknown) => withView({ cells: [cell, ...cells.slice(1)] });
    const bent = [
      result({ ...outcome, summary: { ...summary, source: withoutView } }),
      withView({ cells: cells.slice(1) }),
      withView({ cells, extra: 1 }),
      withView([]),
      swap({ kind: "blank" }),
      swap({ kind: "omitted", text: "" }),
      swap({ kind: "text", text: "x".repeat(PREVIEW_TEXT_MAX + 1), length: 900, truncated: true }),
      swap({ kind: "text", text: "abc", length: 2, truncated: false }),
      swap({ kind: "raw", json: "{}", length: 2, truncated: false }),
      swap(
        turnsCell({
          count: 1,
          turns: [[["text", "x".repeat(PREVIEW_TURN_TEXT_MAX + 1)]]],
          truncated: true,
        }),
      ),
      swap(turnsCell({ count: 1, turns: [[["text", 5]]], truncated: false })),
      swap(turnsCell({ count: 0, turns: [[["text", "a"]]], truncated: false })),
      swap(
        turnsCell({
          count: 100,
          turns: Array.from({ length: PREVIEW_TURNS_MAX + 1 }, () => [["text", "a"]]),
          truncated: false,
        }),
      ),
    ];
    for (const message of bent) expect(readWorkerMessage(message)).toBeNull();
  });

  it("refuses a list-title cell whose size or first turn has the wrong shape", () => {
    const { outcome, summary, source } = accepted();
    const [row] = source.titleRows;
    const [column, cell] = row?.cells.find(([name]) => name === "turns") ?? [];
    expect(cell).toMatchObject({
      size: { kind: "turns", count: 1 },
      turns: [["text", { first: "hi", always: true }]],
    });
    const withCell = (change: object) => {
      const titleRows = [{ id: "a", cells: [[column, { ...cell, ...change }]] }];
      return readWorkerMessage(
        result({ ...outcome, summary: { ...summary, source: { ...source, titleRows } } }),
      );
    };
    expect(withCell({})).not.toBeNull();
    for (const change of [
      { size: { kind: "words", count: 1 } },
      { size: { kind: "items", count: 0 } },
      { size: { kind: "items", count: 1, extra: 1 } },
      { size: undefined },
      { turns: [["text", "hi"]] },
      { turns: [["text", { first: "x".repeat(TITLE_TEXT_MAX + 2), always: true }]] },
      { turns: [["text", { first: "hi", always: 1 }]] },
    ]) {
      expect(withCell(change), JSON.stringify(change).slice(0, 80)).toBeNull();
    }
  });

  it("refuses a summary over the total budget even when every list and string is within its cap", () => {
    const { outcome, summary, source } = accepted();
    const names = Array.from(
      { length: MAX_COLUMNS },
      (_, index) => `${String(index)}${"n".repeat(990)}`,
    );
    const cell = {
      summary: { kind: "text", text: "t".repeat(CELL_TEXT_MAX) },
      raw: "r".repeat(CELL_RAW_MAX),
      truncated: true,
    };
    const row = names.map((name) => [name, cell]);
    const heavy = { ...source, columns: names, tableRows: [row, row] };
    expect(payloadWeight(heavy)).toBeGreaterThan(SUMMARY_BUDGET);

    expect(
      readWorkerMessage(result({ ...outcome, summary: { ...summary, source: heavy } })),
    ).toBeNull();
  });

  it("passes on which record is over the limit, and nothing else beside it", () => {
    const outcome = { status: "blocked", reason: "recordSize", n: 7 };

    expect(readWorkerMessage(result(outcome))).toMatchObject({ type: "result", outcome });
    expect(readWorkerMessage(result({ ...outcome, n: "7" }))).toBeNull();
    expect(readWorkerMessage(result({ ...outcome, value: "CANARY" }))).toBeNull();
    expect(readWorkerMessage(result({ status: "blocked", reason: "recordSize" }))).toBeNull();
  });

  it("passes on a file the Worker blocked as unreadable for its size", () => {
    expect(readWorkerMessage(result({ status: "blocked", reason: "unreadable" }))).toEqual({
      type: "result",
      requestId: REQUEST,
      outcome: { status: "blocked", reason: "unreadable" },
    });
  });

  it("refuses a full summary over the budget when its source alone is within it", () => {
    const { outcome, summary, source } = accepted();
    const names = Array.from(
      { length: MAX_COLUMNS },
      (_, index) => `${String(index)}${"n".repeat(990)}`,
    );
    const cell = {
      summary: { kind: "text", text: "t".repeat(CELL_TEXT_MAX) },
      raw: "r".repeat(CELL_RAW_MAX),
      truncated: true,
    };
    const lighter = { ...source, columns: names, tableRows: [names.map((name) => [name, cell])] };
    const path = Array.from({ length: 16 }, (_, index) => `${String(index)}${"p".repeat(990)}`);
    const candidates = Array.from({ length: MAX_CANDIDATES }, () => ({ path, count: 2, score: 1 }));
    const full = { candidates, sourcePath: summary.sourcePath, source: lighter };
    expect(payloadWeight(lighter)).toBeLessThan(SUMMARY_BUDGET);
    expect(payloadWeight(full)).toBeGreaterThan(SUMMARY_BUDGET);

    expect(readWorkerMessage(result({ ...outcome, summary: full }))).toBeNull();
  });
});

describe("readWorkerMessage: the prefill answer", () => {
  const LIMITS = {
    maxDepth: 8,
    maxNodes: 500,
    maxTextLength: 100,
    distinctValuesMax: 500,
    errorsMax: PREFILL_ERRORS_MAX,
  };

  /** A real prefill summary, as the Worker builds it, to bend in each test. */
  function prefillSummary(): PrefillFileSummary {
    const records = [
      {
        sentiment: "pos",
        labels: [["emotion", "joy"]],
        scores: { valence: 0.2 },
        spans: [{ start: 0, end: 3, label: "PER" }],
        relations: [
          {
            e1: { start: 0, end: 2, text: "a" },
            rel: "is",
            e2: { start: 3, end: 5, text: "b" },
            relation_type: "causes",
          },
        ],
      },
      { sentiment: "neg", labels: [["emotion", 1]] },
    ];
    return scanPrefill(records, {
      sourcePath: [],
      outputColumns: ["sentiment", "labels", "scores", "spans", "relations"],
      limits: LIMITS,
    });
  }

  function prefill(summary: unknown): unknown {
    return { type: "prefill", requestId: REQUEST, summary };
  }

  it("accepts the summary the Worker builds, and a null summary", () => {
    const summary = prefillSummary();

    expect(readWorkerMessage(prefill(summary))).toEqual({
      type: "prefill",
      requestId: REQUEST,
      summary,
    });
    expect(readWorkerMessage(prefill(null))).toEqual({
      type: "prefill",
      requestId: REQUEST,
      summary: null,
    });
  });

  it("refuses a summary missing a field or with a key beyond the schema", () => {
    const summary = prefillSummary();
    const without = (value: object, key: string) =>
      Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
    const withoutFirst = without(summary, "firstRecord");
    const [name, columnSummary] = summary.columns[0] ?? ["", {}];
    const withoutCount = without(columnSummary, "errorCount");

    expect(readWorkerMessage(prefill(withoutFirst))).toBeNull();
    expect(readWorkerMessage(prefill({ ...summary, extra: 1 }))).toBeNull();
    expect(readWorkerMessage(prefill({ ...summary, columns: [[name, withoutCount]] }))).toBeNull();
    expect(readWorkerMessage({ type: "prefill", requestId: REQUEST })).toBeNull();
  });

  it("refuses values of the wrong shape", () => {
    const summary = prefillSummary();
    const bend = (column: Record<string, unknown>) => ({
      ...summary,
      columns: [["sentiment", { ...summary.columns[0]?.[1], ...column }]],
    });

    expect(readWorkerMessage(prefill(bend({ shape: "text" })))).toBeNull();
    expect(readWorkerMessage(prefill(bend({ values: [["pos", 0]] })))).toBeNull();
    expect(readWorkerMessage(prefill(bend({ errors: [{ row: 1, code: "nope" }] })))).toBeNull();
    expect(
      readWorkerMessage(prefill(bend({ tree: [{ id: 1, parent: null, row: 1 }] }))),
    ).toBeNull();
    expect(readWorkerMessage(prefill({ ...summary, recordCount: -1 }))).toBeNull();
    expect(
      readWorkerMessage(
        prefill({
          ...summary,
          firstRecord: {
            values: [
              [
                "spans",
                { shape: "spans", value: [{ segment: null, start: "0", end: 3, label: "A" }] },
              ],
            ],
          },
        }),
      ),
    ).toBeNull();
    expect(
      readWorkerMessage(
        prefill({
          ...summary,
          firstRecord: {
            values: [
              [
                "spans",
                {
                  shape: "spans",
                  value: [{ segment: null, start: Infinity, end: 3, label: "A" }],
                },
              ],
            ],
          },
        }),
      ),
    ).toBeNull();
  });

  it("位置是 1.5 的回應通過驗證: positions only have to be finite numbers", () => {
    const summary = {
      ...prefillSummary(),
      firstRecord: {
        values: [
          [
            "spans",
            { shape: "spans", value: [{ segment: null, start: 1.5, end: -2, label: "A" }] },
          ],
          [
            "relations",
            {
              shape: "triples",
              value: [
                {
                  e1: { segment: null, start: 5, end: 5, text: "a" },
                  rel: { text: "is", position: { segment: 0, start: 7.5, end: 2 } },
                  e2: { segment: null, start: 0.5, end: 9, text: "b" },
                  relationType: null,
                },
              ],
            },
          ],
        ],
      },
    };

    expect(readWorkerMessage(prefill(summary))).not.toBeNull();
  });

  it("accepts what the Worker reads of every segment and relation shape", () => {
    const end = (segment: unknown) => ({ segment, start: 0, end: 1, text: "a" });
    const records = [
      {
        spans: [undefined, null, 0, 1, -1, 0.5, "0", true, {}].map((segment) => ({
          ...(segment === undefined ? {} : { segment }),
          start: 0,
          end: 1,
          label: "A",
        })),
        relations: ["is", { text: "is" }, { segment: "1", start: 0, end: 1, text: "is" }].map(
          (rel) => ({ e1: end(0), rel, e2: end({}) }),
        ),
      },
    ];
    const summary = scanPrefill(records, {
      sourcePath: [],
      outputColumns: ["spans", "relations"],
      limits: LIMITS,
    });

    expect(summary.columns.map(([, found]) => found.shape)).toEqual(["spans", "triples"]);
    expect(readWorkerMessage(prefill(summary))).toEqual({
      type: "prefill",
      requestId: REQUEST,
      summary,
    });
  });

  it("refuses a span or a relation with a key beyond the schema or a wrong segment", () => {
    const span = { segment: null, start: 0, end: 1, label: "A" };
    const position = { segment: null, start: 0, end: 1 };
    const end = { ...position, text: "a" };
    const withFirst = (value: unknown) =>
      readWorkerMessage(
        prefill({ ...prefillSummary(), firstRecord: { values: [["out", value]] } }),
      );
    const withSpan = (value: unknown) => withFirst({ shape: "spans", value: [value] });
    const withRel = (rel: unknown) =>
      withFirst({ shape: "triples", value: [{ e1: end, rel, e2: end, relationType: null }] });

    expect(withSpan(span)).not.toBeNull();
    expect(withSpan({ ...span, extra: 1 })).toBeNull();
    expect(withSpan({ ...span, segment: "0" })).toBeNull();
    expect(withSpan({ start: 0, end: 1, label: "A" })).toBeNull();
    expect(withRel({ text: "is", position })).not.toBeNull();
    expect(withRel({ text: "is", position: { ...position, text: "is" } })).toBeNull();
    expect(withRel({ text: "is", position: null, extra: 1 })).toBeNull();
    expect(withRel("is")).toBeNull();
  });

  it("refuses a prefill summary over the budget", () => {
    const summary = prefillSummary();
    const heavy = {
      ...summary,
      firstRecord: { values: [["text", { shape: "label", value: "x".repeat(SUMMARY_BUDGET) }]] },
    };

    expect(readWorkerMessage(prefill(heavy))).toBeNull();
  });
});

describe("readWorkerMessage: the answer about a data split column", () => {
  const answer = (result: unknown) => ({ type: "splitCheck", requestId: REQUEST, result });

  it("takes a count and whether there is a test record, or null", () => {
    for (const result of [{ invalid: 1, hasTest: false }, { invalid: 0, hasTest: true }, null]) {
      expect(readWorkerMessage(answer(result))).toEqual(answer(result));
    }
  });

  it("refuses anything else, above all a record's value", () => {
    for (const result of [
      undefined,
      { invalid: -1, hasTest: false },
      { invalid: 1.5, hasTest: false },
      { invalid: 1, hasTest: "yes" },
      { invalid: 1 },
      { invalid: 1, hasTest: false, values: ["holdout"] },
    ]) {
      expect(readWorkerMessage(answer(result))).toBeNull();
    }
    expect(readWorkerMessage({ ...answer(null), extra: 1 })).toBeNull();
  });
});
