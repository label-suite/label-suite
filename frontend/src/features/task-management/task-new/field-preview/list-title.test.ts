/**
 * The list title rules (spec task-creation 「清單標題」; spec 03-02 §清單標題
 * 第 1–11 條; clarification Q1, Q16).
 */
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, i18n } from "@/lib/i18n";

import caseList from "../../../../../../backend/tests/contracts/list_title_cases.json";
import { isPlainObject, type DatasetRecord } from "../dataset/record-source";
import { titleRow } from "../dataset/record-views";
import type { FieldRole } from "../field-role";
import {
  listTitleOptions,
  listTitlePreview,
  listTitleText,
  reconcileListTitle,
  type ListTitleDialogue,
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

  it("auto: titles a confirmed dialogue column by its first turn, otherwise by how many it has", () => {
    const records: DatasetRecord[] = [{ turns: [{ text: "你好", who: "A" }, { text: "嗨" }] }];
    const inputRoles = roles([["turns", "input"]]);

    expect(listTitlePreview(records.map(titleRow), null, ["turns"], inputRoles, null)).toEqual([
      { kind: "items", count: 2 },
    ]);
    expect(
      listTitlePreview(records.map(titleRow), null, ["turns"], inputRoles, {
        column: "turns",
        text: "text",
        speaker: null,
      }),
    ).toEqual([{ kind: "text", text: "你好" }]);
  });

  it("a chosen object-array column shows its first item's text", () => {
    const records: DatasetRecord[] = [{ turns: [{ n: 1, say: "早安", who: "A" }] }];

    expect(listTitlePreview(records.map(titleRow), "turns", ["turns"], roles([]), null)).toEqual([
      { kind: "text", text: "早安" },
    ]);
  });
});

/** One case of `list_title_cases.json`; its `about` says how to read it. */
interface TitleCase {
  /** What the case is about. */
  name: string;
  /** Each column's role, in column order; "" is a column that is not used. */
  roles: Record<string, string | undefined>;
  /** The confirmed dialogue. */
  thread: ListTitleDialogue | null;
  /** The record as the file has it. */
  record: string;
  /** The title in each language, or null when no input gives one. */
  expected: Record<string, string> | null;
  /** The title where a browser loses the spelling of a number. */
  browser?: Record<string, string>;
}

const CASES: readonly TitleCase[] = caseList.cases;

describe("預覽和標記清單的摘要相同 (backend/tests/contracts/list_title_cases.json)", () => {
  afterEach(async () => {
    await changeInterfaceLanguage("zh-TW");
  });

  it("has cases", () => {
    expect(CASES.length).toBeGreaterThan(20);
  });

  it.each(CASES.map((each) => [each.name, each] as const))("%s", async (_name, each) => {
    const record: unknown = JSON.parse(each.record);
    if (!isPlainObject(record)) throw new Error("not a record");
    const caseRoles = new Map<string, FieldRole>(
      Object.entries(each.roles).map(([column, role]) => [
        column,
        role === "input" || role === "output" || role === "evidence" ? role : "unused",
      ]),
    );
    const [line] = listTitlePreview(
      [titleRow(record)],
      null,
      Object.keys(each.roles),
      caseRoles,
      each.thread,
    );
    if (line === undefined) throw new Error("no line");
    if (each.expected === null) {
      expect(line).toEqual({ kind: "row", row: 1 });
      return;
    }
    for (const language of ["zh-TW", "en"] as const) {
      await changeInterfaceLanguage(language);
      expect(listTitleText(line, i18n.getFixedT(language, "taskNew"))).toBe(
        (each.browser ?? each.expected)[language],
      );
    }
  });

  it("takes a member of the first turn alone, never the object's built-in", () => {
    const records: DatasetRecord[] = [{ talk: [{ say: "hi" }, { say: "yo", toString: "x" }] }];
    const line = listTitlePreview(
      records.map(titleRow),
      null,
      ["talk"],
      roles([["talk", "input"]]),
      { column: "talk", text: "say", speaker: "toString" },
    );
    expect(line).toEqual([{ kind: "text", text: "hi" }]);
  });

  it("has no title from a list without a single turn in the confirmed dialogue", () => {
    const talk = { column: "talk", text: "say", speaker: null };
    expect(
      listTitlePreview(
        [{ talk: ["a", "b"] }].map(titleRow),
        null,
        ["talk"],
        roles([["talk", "input"]]),
        talk,
      ),
    ).toEqual([{ kind: "row", row: 1 }]);
  });

  it("keeps a speaker and a text that look like a placeholder as they are", () => {
    const line = { kind: "said", speaker: "{{text}} $&", text: "$t(x) {{speaker}}" } as const;
    expect(listTitleText(line, i18n.getFixedT("zh-TW", "taskNew"))).toBe(
      "{{text}} $&：$t(x) {{speaker}}",
    );
  });
});

describe("a chosen dialogue column", () => {
  const TALK = { column: "talk", text: "say", speaker: "who" };
  const t = i18n.getFixedT("zh-TW", "taskNew");

  /** The preview of one record with `talk` chosen. */
  function chosen(talk: unknown): string | undefined {
    const [line] = listTitlePreview([titleRow({ talk })], "talk", ["talk"], roles([]), TALK);
    return line === undefined ? undefined : listTitleText(line, t);
  }

  it("has the speaker in front, and the whole is cut at 40 characters", () => {
    expect(chosen([{ text: "別的", who: "王小明", say: "你好" }])).toBe("王小明：你好");
    expect(chosen([{ who: "王小明", say: "字".repeat(60) }])).toBe(`王小明：${"字".repeat(36)}…`);
    expect(chosen([{ who: "王小明", say: "字".repeat(36) }])).toBe(`王小明：${"字".repeat(36)}`);
  });

  it("is only the text without a speaker, and blank without a text", () => {
    expect(chosen([{ who: " ", say: "你好" }])).toBe("你好");
    expect(chosen([{ who: "王小明", say: " " }])).toBe("（空白）");
  });
});
