/**
 * The dataset prefill's pure transitions (system-design §狀態 從資料集帶入;
 * clarification Q4, Q25): progress, reset and the answers that finish, refuse
 * or are ignored.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { mergeSummaries, summarizeRecords } from "./dataset/field-profile";
import type { PrefillFileSummary } from "./dataset/prefill-scan";
import { prefillLimits } from "./draft-jobs";
import { prefillProgress, receivePrefill, resetPrefill, startPrefill } from "./draft-prefill";
import { fileOf } from "./label-config/prefill/prefill.test-helper";
import { getTaskNewDraft, resetTaskNewDraft } from "./task-new-draft-store";
import { OPTIONS_ZH } from "./task-new-fixtures.test-helper";

const SUMMARY: PrefillFileSummary = { recordCount: 0, columns: [], firstRecord: null };

beforeEach(() => {
  resetTaskNewDraft();
});

function reading(fileIds: string[]) {
  return startPrefill(getTaskNewDraft(), "basis", fileIds, [1, 2]);
}

describe("startPrefill and resetPrefill", () => {
  it("starts reading with the basis and jobs, and resets back to idle", () => {
    const started = reading(["a", "b"]);

    expect(started.prefill).toMatchObject({ status: "reading", basis: "basis", jobIds: [1, 2] });
    expect(resetPrefill(started).prefill).toMatchObject({ status: "idle", basis: null });
  });

  it("returns the same draft when there is nothing to reset", () => {
    const draft = getTaskNewDraft();

    expect(resetPrefill(draft)).toBe(draft);
  });
});

describe("prefillProgress", () => {
  it("shares one file's percent over every file and keeps the draft when nothing moves", () => {
    const started = reading(["a", "b"]);

    const half = prefillProgress(started, "b", 50);
    expect(half.prefill.progress).toBe(75);
    expect(prefillProgress(half, "b", 50)).toBe(half);
  });

  it("ignores a file that is not being read and a prefill that is not reading", () => {
    const started = reading(["a"]);

    expect(prefillProgress(started, "other", 40)).toBe(started);
    expect(prefillProgress(getTaskNewDraft(), "a", 40)).toBe(getTaskNewDraft());
  });
});

describe("receivePrefill", () => {
  it("ignores an answer when no prefill is reading or the file is not one of its files", () => {
    const idle = getTaskNewDraft();
    const started = reading(["a"]);

    expect(receivePrefill(idle, "a", SUMMARY, OPTIONS_ZH)).toBe(idle);
    expect(receivePrefill(started, "other", SUMMARY, OPTIONS_ZH)).toBe(started);
  });

  it("marks the prefill unreadable for a file that could not be read or without options", () => {
    const started = reading(["a", "b"]);

    expect(receivePrefill(started, "a", null, OPTIONS_ZH).prefill).toMatchObject({
      status: "unreadable",
      jobIds: [],
    });
    expect(receivePrefill(started, "a", SUMMARY, null).prefill.status).toBe("unreadable");
  });

  it("waits for the other files and finishes on the last answer", () => {
    const started = reading(["a", "b"]);

    const waiting = receivePrefill(started, "a", SUMMARY, OPTIONS_ZH);
    expect(waiting.prefill.status).toBe("reading");

    const done = receivePrefill(waiting, "b", SUMMARY, OPTIONS_ZH);
    expect(done.prefill).toMatchObject({ progress: 100, jobIds: [], version: 1 });
    expect(done.prefill.plan).not.toBeNull();
    expect(["done", "failed"]).toContain(done.prefill.status);
  });
});

describe("receivePrefill: a column without a value somewhere", () => {
  /** What the prefill of two one-column files gives the single label. */
  function planOf(...files: Record<string, unknown>[][]) {
    const summaries = files.map((records) => {
      const summary = summarizeRecords(records);
      if (summary === null) throw new Error("the records exceed the summary budget");
      return summary;
    });
    const draft = getTaskNewDraft();
    const { profile } = mergeSummaries(summaries);
    const ids = files.map((_, index) => String(index));
    const started = startPrefill(
      {
        ...draft,
        inputTypeKey: "single_item",
        outputTypeKeys: ["single_label"],
        dataset: { ...draft.dataset, profile },
      },
      "basis",
      ids,
      [],
    );
    return files.reduce(
      (current, records, index) =>
        receivePrefill(current, String(index), fileOf(records, ["label"]), OPTIONS_ZH),
      started,
    ).prefill.plan;
  }

  it("asks every file whether the column is complete, not only the one being read", () => {
    expect(planOf([{ label: "a" }], [{ label: "b" }])?.firstValues).toHaveLength(1);
    expect(planOf([{ label: "a" }], [{ label: "b" }, { text: "x" }])?.firstValues).toEqual([]);
  });
});

describe("receivePrefill: the texts of the chosen input type", () => {
  const spans = [
    { segment: 1, start: 0, end: 2, label: "LOC" },
    { start: 0, end: 2, label: "PER" },
  ];
  /** The answer to one record of `spans` under an input type. */
  function answer(inputTypeKey: string) {
    const started = startPrefill(
      { ...getTaskNewDraft(), inputTypeKey, outputTypeKeys: ["sequence_tagging"] },
      "basis",
      ["a"],
      [1],
    );
    const summary = fileOf([{ spans }], ["spans"]);
    return receivePrefill(started, "a", summary, OPTIONS_ZH).prefill.checked;
  }

  it("checks an item pair's positions by the text they name", () => {
    const checked = answer("item_pair");

    expect(checked?.accepted?.values).toEqual([["spans", { shape: "spans", value: [spans[0]] }]]);
    expect(checked?.rejected).toEqual([
      { column: "spans", segment: null, start: 0, end: 2, reason: "missingSegment" },
    ]);
  });

  it("ignores the texts named for a single item", () => {
    const checked = answer("single_item");

    expect(checked?.rejected).toEqual([]);
    expect(checked?.accepted?.values).toEqual([
      ["spans", { shape: "spans", value: spans.map((span) => ({ ...span, segment: null })) }],
    ]);
  });
});

describe("prefillLimits", () => {
  it("uses the shipped limits without options and the tree's own with them", () => {
    expect(prefillLimits(null)).toMatchObject({
      maxDepth: 8,
      maxNodes: 500,
      maxTextLength: 100,
      distinctValuesMax: 500,
    });
    expect(prefillLimits(OPTIONS_ZH).distinctValuesMax).toBe(
      OPTIONS_ZH.limits.prefillDistinctValuesMax,
    );
    expect(prefillLimits({ ...OPTIONS_ZH, categories: [] }).maxNodes).toBe(500);
  });
});
