/**
 * The list title rules (spec task-creation 「清單標題」; spec 03-02 §清單標題
 * 第 1–11 條; clarification Q1, Q16).
 */
import { titleRow } from "../dataset/record-views";
import { describe, expect, it } from "vitest";

import type { DatasetRecord } from "../dataset/record-source";
import type { FieldRole } from "../field-role";
import {
  listTitleOptions,
  listTitlePreview,
  reconcileListTitle,
  type ListTitleState,
} from "./list-title";

const COLUMNS = ["id", "text", "context", "gold_label", "meta"];

function roles(entries: [string, FieldRole][]): Map<string, FieldRole> {
  return new Map(entries);
}

const MIXED_ROLES = roles([
  ["text", "input"],
  ["context", "evidence"],
  ["gold_label", "output"],
]);

const CHOSEN_TEXT: ListTitleState = { field: "text", stale: false };
const CHOSEN_ID: ListTitleState = { field: "id", stale: false };

describe("listTitleOptions", () => {
  it("[03-02-S38] offers Input, Evidence and a non-Output id only", () => {
    const options = listTitleOptions([], COLUMNS, MIXED_ROLES);

    expect(options.map((option) => option.column)).toEqual(["id", "text", "context"]);
  });

  it("不自動猜測背景與輸出: offers nothing from answer-like columns left unused", () => {
    const options = listTitleOptions([], ["gold_label", "answer", "gold_entities"], roles([]));

    expect(options).toEqual([]);
  });

  it("marks an object-array column as titled by its first item's text", () => {
    expect(listTitleOptions(["turns"], ["turns"], roles([["turns", "input"]]))).toEqual([
      { column: "turns", firstItemText: true },
    ]);
  });
});

describe("reconcileListTitle", () => {
  it("[03-02-S40] falls back to auto with the notice when the chosen Input becomes not used", () => {
    const next = reconcileListTitle(CHOSEN_TEXT, COLUMNS, roles([["text", "unused"]]));

    expect(next).toEqual({ field: null, stale: true });
  });

  it("[03-02-S41] falls back to auto when the chosen id becomes Output", () => {
    expect(reconcileListTitle(CHOSEN_ID, COLUMNS, roles([["id", "output"]]))).toEqual({
      field: null,
      stale: true,
    });
  });

  it("[03-02-S43] keeps id when it becomes not used", () => {
    expect(reconcileListTitle(CHOSEN_ID, COLUMNS, roles([["id", "unused"]]))).toEqual(CHOSEN_ID);
  });

  it("falls back when the chosen column no longer exists in the source", () => {
    expect(reconcileListTitle(CHOSEN_ID, ["text"], roles([]))).toEqual({
      field: null,
      stale: true,
    });
  });

  it("失效提示會一直留著: keeps the notice through later role changes", () => {
    const stale: ListTitleState = { field: null, stale: true };

    expect(reconcileListTitle(stale, COLUMNS, MIXED_ROLES)).toEqual(stale);
  });
});

describe("listTitlePreview", () => {
  it("選定欄位的標題截斷與空白: cuts at 40 characters with an ellipsis, and marks blank", () => {
    const records = [{ text: "字".repeat(60) }, { text: "" }];

    expect(
      listTitlePreview(records.map(titleRow), "text", ["text"], roles([["text", "input"]]), null),
    ).toEqual([{ kind: "text", text: `${"字".repeat(40)}…` }, { kind: "blank" }]);
  });

  it("shows the first three records only", () => {
    const records = ["a", "b", "c", "d"].map((text) => ({ text }));

    expect(listTitlePreview(records.map(titleRow), "text", ["text"], roles([]), null)).toHaveLength(
      3,
    );
  });

  it("auto: takes the first Input with text, uncut, then a non-Output id, then the row", () => {
    const long = "長".repeat(50);
    const records: DatasetRecord[] = [
      { id: 7, a: "", b: long },
      { id: 8, a: "", b: "" },
      { id: null, a: "", b: "" },
    ];
    const inputRoles = roles([
      ["a", "input"],
      ["b", "input"],
    ]);

    expect(
      listTitlePreview(records.map(titleRow), null, ["id", "a", "b"], inputRoles, null),
    ).toEqual([
      { kind: "text", text: long },
      { kind: "text", text: "8" },
      { kind: "row", row: 3 },
    ]);
  });

  it("auto: never titles with a non-Input column, and skips an Output id", () => {
    const records: DatasetRecord[] = [{ id: 1, gold_label: "pos" }];
    const outputRoles = roles([
      ["id", "output"],
      ["gold_label", "output"],
    ]);

    expect(
      listTitlePreview(records.map(titleRow), null, ["id", "gold_label"], outputRoles, null),
    ).toEqual([{ kind: "row", row: 1 }]);
  });

  it("auto: titles a confirmed dialogue column by its turns' text, never an object as text", () => {
    const records: DatasetRecord[] = [{ turns: [{ text: "你好", who: "A" }, { text: "嗨" }] }];
    const inputRoles = roles([["turns", "input"]]);

    expect(listTitlePreview(records.map(titleRow), null, ["turns"], inputRoles, null)).toEqual([
      { kind: "row", row: 1 },
    ]);
    expect(
      listTitlePreview(records.map(titleRow), null, ["turns"], inputRoles, {
        column: "turns",
        text: "text",
      }),
    ).toEqual([{ kind: "text", text: "你好 嗨" }]);
  });

  it("a chosen object-array column shows its first item's text", () => {
    const records: DatasetRecord[] = [{ turns: [{ n: 1, say: "早安", who: "A" }] }];

    expect(listTitlePreview(records.map(titleRow), "turns", ["turns"], roles([]), null)).toEqual([
      { kind: "text", text: "早安" },
    ]);
  });
});
