/**
 * A dataset that starts with imported files (dataset-classify specs
 * task-dataset-replacement 「有已匯入的檔案時不能換資料列來源」, 「只有靠資料的設定
 * 跟著變」; task-new-basics design D4 for the rest, in task-new-draft-store.test.ts).
 */
import { describe, expect, it } from "vitest";

import type { ImportedSummary } from "./draft-dataset";
import {
  acceptFile,
  assignRole,
  completeSource,
  currentRoles,
  dialogueOf,
  redetect,
  removeFile,
  type DatasetDraft,
  type DraftFile,
} from "./dataset-draft";
import { columnsBlock } from "./dataset-changes";
import { summarizeRecords, type SourceSummary } from "./dataset/field-profile";
import { findRecordSources, sourceKey } from "./dataset/record-source";
import { BLANK_DRAFT } from "./draft-transitions";
import { OPTIONS_ZH } from "./task-new-fixtures.test-helper";

const ROOT = sourceKey([]);

function summaryOf(records: Record<string, unknown>[]): SourceSummary {
  const summary = summarizeRecords(records);
  if (summary === null) throw new Error("no summary");
  return summary;
}

function importedOf(records: Record<string, unknown>[]): ImportedSummary {
  return {
    path: [],
    files: [{ name: "a.json", size: 100 }],
    summary: summaryOf(records),
    partial: new Set(),
  };
}

function fileOf(id: string, records: Record<string, unknown>[]): DraftFile {
  const file = new File([], `${id}.json`);
  return {
    id,
    file,
    name: file.name,
    size: 10,
    status: "ready",
    progress: 100,
    candidates: findRecordSources(records),
    summaries: new Map([[ROOT, summaryOf(records)]]),
  };
}

const IMPORTED = [
  { id: "1", text: "一", note: "甲" },
  { id: "2", text: "二", note: "乙" },
];

function draftWith(change: Partial<DatasetDraft> = {}): DatasetDraft {
  const { inputTypeKey, ...rest } = BLANK_DRAFT;
  return completeSource(
    { ...rest, inputTypeKey, sourcePath: [], imported: importedOf(IMPORTED), ...change },
    OPTIONS_ZH,
  );
}

describe("a dataset with imported files", () => {
  it("lists only the imported columns, whatever else a new file has", () => {
    const file = fileOf("b", [{ id: "3", text: "三", note: "丙", label: "CANARY" }]);
    const draft = draftWith({ files: [file] });

    expect(draft.dataset.profile?.columns).toEqual(["id", "text", "note"]);
    expect(draft.dataset.profile?.total).toBe(3);
    expect(draft.dataset.candidates).toEqual([{ path: [], key: ROOT, count: 3 }]);
  });

  it("does not count a column the new file lacks as missing: the platform compares the columns", () => {
    const draft = draftWith({ files: [fileOf("b", [{ id: "3", text: "三" }])] });

    expect(draft.dataset.profile?.fields.get("note")).toMatchObject({ missing: 0, partial: true });
    expect(draft.dataset.profile?.fields.get("text")?.partial).toBeUndefined();
  });

  it("takes a new file's columns when the imported files hold no record", () => {
    const empty = { ...importedOf(IMPORTED), summary: { ...summaryOf(IMPORTED), count: 0 } };
    const draft = draftWith({ imported: empty, files: [fileOf("b", [{ body: "三" }])] });

    expect(draft.dataset.profile?.columns).toEqual(["body"]);
  });

  it("keeps the source and guesses an input again when the roles start over", () => {
    const chosen = assignRole(draftWith({ inputTypeKey: "single_item" }), "note", "input", null);

    const next = redetect(chosen, OPTIONS_ZH);

    expect(next.sourcePath).toEqual([]);
    expect(currentRoles(next).roles.get("note")).toBeUndefined();
    expect(currentRoles(next).roles.get("text")).toBe("input");
  });

  it("stays usable after its new files are removed", () => {
    const draft = draftWith({ files: [fileOf("b", IMPORTED)] });

    const next = removeFile(draft, "b", OPTIONS_ZH);

    expect(next.dataset.profile?.total).toBe(2);
  });

  it("chooses a source for a file whose answer comes after the imported ones went", () => {
    const file = { ...fileOf("b", IMPORTED), candidates: null, summaries: new Map() };
    const draft: DatasetDraft = { ...draftWith(), imported: null, sourcePath: null, files: [file] };
    const summary = {
      candidates: findRecordSources(IMPORTED),
      sourcePath: [],
      source: summaryOf(IMPORTED),
    };

    const next = acceptFile(draft, "b", summary, false, OPTIONS_ZH);

    expect(next.sourcePath).toEqual([]);
    expect(currentRoles(next).roles.get("text")).toBe("input");
  });
});

describe("limits beside imported files", () => {
  const summaryFile = (records: Record<string, unknown>[]) => ({
    candidates: findRecordSources(records),
    sourcePath: [],
    source: summaryOf(records),
  });

  it("compares a new file's columns with the other new ones, never with the imported ones", () => {
    const draft = draftWith({ files: [fileOf("b", IMPORTED), fileOf("c", IMPORTED)] });

    expect(columnsBlock(draft, "c", summaryFile([{ other: 1 }]))).toEqual({ reason: "columns" });
    expect(columnsBlock(draft, "c", summaryFile(IMPORTED))).toBeNull();
    expect(columnsBlock(draftWith(), "c", summaryFile([{ other: 1 }]))).toBeNull();
  });
});

describe("the roles stored before a draft had a dataset", () => {
  it("存過的用途保留新檔案有的: put back where the file has the column, and nothing else is guessed over them", () => {
    const stored = new Map([
      ["note", "input" as const],
      ["channel", "evidence" as const],
    ]);
    const file = { ...fileOf("b", IMPORTED), candidates: null, summaries: new Map() };
    const draft: DatasetDraft = {
      ...draftWith({ inputTypeKey: "single_item" }),
      imported: null,
      sourcePath: null,
      sourceRoles: new Map(),
      storedRoles: stored,
      files: [file],
    };
    const summary = {
      candidates: findRecordSources(IMPORTED),
      sourcePath: [],
      source: summaryOf(IMPORTED),
    };

    const next = acceptFile(draft, "b", summary, true, OPTIONS_ZH);

    expect([...currentRoles(next).roles]).toEqual([["note", "input"]]);
  });
});

describe("a stored dialogue mapping", () => {
  const detection = { column: "note", textKeys: ["text"], turnIdKeys: [], replyKeys: [] };
  const mapping = { text: "text", speaker: null, turnId: null, replyTo: null };

  it("is offered while its column has a role, whatever the first records show", () => {
    const draft = assignRole(
      draftWith({
        storedDialogue: { detection, mapping },
        dialogue: { column: "note", declined: false, mapping },
      }),
      "note",
      "evidence",
      OPTIONS_ZH,
    );

    expect(dialogueOf(draft, OPTIONS_ZH)).toBe(detection);
    expect(draft.dialogue).toEqual({ column: "note", declined: false, mapping });

    const dropped = assignRole(draft, "note", "unused", OPTIONS_ZH);
    expect(dialogueOf(dropped, OPTIONS_ZH)).toBeNull();
    expect(dropped.dialogue.column).toBeNull();
  });
});
