/**
 * Reading a save back (design D3; ui-design §重新整理後的還原; spec task-creation
 * 「保存讀不回時從空白開始」): a save comes from browser storage, so any part
 * that does not read back makes the whole save unreadable, and the page
 * starts blank instead of showing something half restored.
 */
import { describe, expect, it } from "vitest";

import { parseSavedDraft } from "./draft-restore-parse";

/** A save as `toSavedDraft` writes it, with every optional part present. */
function saved(): Record<string, unknown> {
  return {
    draft: {
      step: 3,
      taskName: "情感分類",
      categoryKeys: ["classification"],
      inputTypeKey: "single_item",
      outputTypeKeys: ["single_label"],
      sourcePath: ["items", 0],
      sourceRoles: new Map([
        ['["items",0]', { roles: new Map([["text", "input"]]), assigned: new Set(["text"]) }],
      ]),
      listTitle: { field: "text", stale: false },
      dialogue: {
        column: "turns",
        declined: false,
        mapping: { text: "utterance", speaker: null, turnId: null, replyTo: null },
      },
      outputSettings: { single_label: { allow_bypass: true } },
      configEditor: { format: "json", text: "{}", status: "synced" },
      itemNames: [],
      itemNamesBasis: null,
      prefill: { basis: "basis-1" },
    },
    startup: { samplingRaw: "13", edited: true, prefilled: 12, isolationEnabled: false },
    guidelines: {
      annotator: { text: "先讀完整句", files: [] },
      reviewer: { text: "", files: [] },
      forceDisplay: true,
    },
    attempt: { key: "key-1", expectedAccountId: "account-a" },
  };
}

/** `saved()` with the value at `path` replaced. */
function with_(path: (string | number)[], value: unknown): Record<string, unknown> {
  const root = saved();
  let parent: unknown = root;
  for (const part of path.slice(0, -1)) parent = Reflect.get(Object(parent), part);
  Reflect.set(Object(parent), path.at(-1) ?? "", value);
  return root;
}

describe("parseSavedDraft", () => {
  it("reads back every part of a whole save", () => {
    const parsed = parseSavedDraft(saved());

    expect(parsed?.choices).toMatchObject({
      step: 3,
      taskName: "情感分類",
      sourcePath: ["items", 0],
      listTitle: { field: "text", stale: false },
      editor: { format: "json", text: "{}", status: "synced" },
      prefillRead: true,
    });
    expect(parsed?.choices.sourceRoles.get('["items",0]')?.roles.get("text")).toBe("input");
    expect(parsed?.startup).toEqual({
      samplingRaw: "13",
      edited: true,
      prefilled: 12,
      isolationEnabled: false,
    });
    expect(parsed?.guidelines).toEqual({
      annotatorText: "先讀完整句",
      reviewerText: "",
      forceDisplay: true,
    });
    expect(parsed?.attempt).toEqual({ key: "key-1", expectedAccountId: "account-a" });
  });

  it("takes back the empty parts a fresh page has", () => {
    const fresh = with_(["draft", "sourcePath"], null);
    Reflect.set(Object(fresh.draft), "prefill", { basis: null });
    Reflect.set(Object(fresh.startup), "prefilled", null);
    Reflect.set(Object(fresh.attempt), "key", null);

    const parsed = parseSavedDraft(fresh);

    expect(parsed?.choices.sourcePath).toBeNull();
    expect(parsed?.choices.prefillRead).toBe(false);
    expect(parsed?.startup.prefilled).toBeNull();
    expect(parsed?.attempt.key).toBeNull();
  });

  it("brings an editor saved with an error back as unsaved, to be checked again on save", () => {
    expect(
      parseSavedDraft(with_(["draft", "configEditor", "status"], "error"))?.choices.editor,
    ).toEqual({ format: "json", text: "{}", status: "unsaved" });
    expect(
      parseSavedDraft(with_(["draft", "configEditor", "status"], "unsaved"))?.choices.editor.status,
    ).toBe("unsaved");
  });

  it.each([
    ["the save itself", [], null],
    ["the guidelines", ["guidelines"], "x"],
    ["the attempt", ["attempt"], null],
    ["the draft", ["draft"], []],
    ["the step", ["draft", "step"], 5],
    ["the task name", ["draft", "taskName"], 1],
    ["the categories", ["draft", "categoryKeys"], [1]],
    ["the input type", ["draft", "inputTypeKey"], 3],
    ["the output types", ["draft", "outputTypeKeys"], "single_label"],
    ["the record source", ["draft", "sourcePath"], { a: 1 }],
    ["a record source part", ["draft", "sourcePath"], [true]],
    ["the roles", ["draft", "sourceRoles"], {}],
    ["a roles key", ["draft", "sourceRoles"], new Map([[1, {}]])],
    ["a roles entry", ["draft", "sourceRoles"], new Map([["k", null]])],
    [
      "a source's roles",
      ["draft", "sourceRoles"],
      new Map([["k", { roles: {}, assigned: new Set() }]]),
    ],
    [
      "a source's assigned",
      ["draft", "sourceRoles"],
      new Map([["k", { roles: new Map(), assigned: [] }]]),
    ],
    [
      "a role",
      ["draft", "sourceRoles"],
      new Map([["k", { roles: new Map([["a", "answer"]]), assigned: new Set() }]]),
    ],
    [
      "a role's column",
      ["draft", "sourceRoles"],
      new Map([["k", { roles: new Map([[1, "input"]]), assigned: new Set() }]]),
    ],
    [
      "an assigned column",
      ["draft", "sourceRoles"],
      new Map([["k", { roles: new Map(), assigned: new Set([1]) }]]),
    ],
    ["the list title", ["draft", "listTitle"], null],
    ["the list title's notice", ["draft", "listTitle", "stale"], "no"],
    ["the list title's field", ["draft", "listTitle", "field"], 1],
    ["the dialogue", ["draft", "dialogue"], null],
    ["the dialogue's decline", ["draft", "dialogue", "declined"], "no"],
    ["the dialogue's mapping", ["draft", "dialogue", "mapping"], null],
    ["the dialogue's column", ["draft", "dialogue", "column"], 1],
    ["a dialogue mapping", ["draft", "dialogue", "mapping", "speaker"], 1],
    ["the settings", ["draft", "outputSettings"], null],
    ["one output's settings", ["draft", "outputSettings", "single_label"], 1],
    ["the editor", ["draft", "configEditor"], null],
    ["the editor's text", ["draft", "configEditor", "text"], 1],
    ["the editor's format", ["draft", "configEditor", "format"], "xml"],
    ["the editor's status", ["draft", "configEditor", "status"], "saving"],
    ["the item names", ["draft", "itemNames"], null],
    ["the item names' basis", ["draft", "itemNamesBasis"], 1],
    ["the prefill", ["draft", "prefill"], null],
    ["the prefill's basis", ["draft", "prefill", "basis"], 1],
    ["step three", ["startup"], null],
    ["the count", ["startup", "samplingRaw"], 13],
    ["whether it was edited", ["startup", "edited"], "yes"],
    ["data isolation", ["startup", "isolationEnabled"], 1],
    ["the prefilled count", ["startup", "prefilled"], "12"],
    ["the annotators' text", ["guidelines", "annotator"], null],
    ["the reviewers' text", ["guidelines", "reviewer", "text"], 1],
    ["force display", ["guidelines", "forceDisplay"], "yes"],
    ["the creation's key", ["attempt", "key"], 1],
    ["the expected account", ["attempt", "expectedAccountId"], 1],
  ] as [string, (string | number)[], unknown][])(
    "a save whose %s does not read back is not taken back at all",
    (_part, path, value) => {
      expect(parseSavedDraft(path.length === 0 ? value : with_(path, value))).toBeNull();
    },
  );
});
