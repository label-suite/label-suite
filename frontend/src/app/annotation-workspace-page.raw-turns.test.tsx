/**
 * An item whose dialogue the task's settings do not say how to read, on the
 * workspace's real route (dialogue-answering 9.3; spec annotation-dialogue
 * 「沒有設定對話串欄位時只能讀」). That the platform refuses a mark on it is proved
 * by the platform's tests.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import {
  ENTITY,
  RELATION,
  SEQUENCE,
  SINGLE,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import type { WorkspaceBackend } from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  answeringBackend,
  card,
  chosen,
  lastSent,
  noticed,
  open,
  saveButton,
  submitButton,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const RAW = '[\n  {\n    "say": "台積電今天開會"\n  }\n]';
const TITLE = {
  "zh-TW": "原始 JSON（尚未設定對話串欄位）",
  en: "Raw JSON (dialogue fields not configured)",
};
const NOTE = {
  "zh-TW":
    "還沒設定對話串欄位，不能在這裡標記。請勾選「無法判定 (Bypass)」並在理由寫明，再回報專案負責人。",
  en: 'The dialogue fields are not set, so you can\'t mark anything here. Select "Unable to determine (Bypass)", say so in the reason, and tell the project leader.',
};
const LANGUAGES = ["zh-TW", "en"] as const;

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  backend.outputTypes = [SEQUENCE];
  backend.prefills = () => [];
  backend.fields = () => [input("talk", RAW, "raw_turns")];
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const raw = () => within(card()).getByTestId("raw-value-content");
const ticks = () => within(card()).getAllByTestId("bypass-toggle");
const firstTick = () => {
  const [tick] = ticks();
  if (tick === undefined) throw new Error("no tick");
  return tick;
};
const reason = () => within(card()).getByRole("textbox", { name: "無法判定的理由" });
const mark = { text: null, segment: null, utterance: null, start: 0, end: 3, label: "ORG" };

describe("沒有設定對話串欄位", () => {
  it.each(LANGUAGES)("[04-02-S130] 沒設定對話串欄位的後備 (%s)", async (language) => {
    await changeInterfaceLanguage(language);
    backend.outputTypes = [ENTITY, RELATION];
    await open();

    expect(raw().textContent).toBe(RAW);
    expect(raw()).toHaveClass("font-mono");
    expect(document.body).not.toHaveTextContent("[object Object]");
    const title = within(card()).getByText(TITLE[language]);
    expect(raw().closest("details")).toHaveAttribute("open");
    fireEvent.click(title);
    expect(raw().closest("details")).not.toHaveAttribute("open");
  });

  const kinds = [
    ["sequence", [SEQUENCE], 1],
    ["entities", [ENTITY], 1],
    ["relations", [RELATION], 1],
    ["entities and relations", [ENTITY, RELATION], 2],
  ] as const;

  it.each(LANGUAGES.flatMap((language) => kinds.map((kind) => [language, ...kind] as const)))(
    "[04-02-S446] 沒設定對話串欄位就不能標 (%s, %s)",
    async (language, _name, outputs, count) => {
      await changeInterfaceLanguage(language);
      backend.outputTypes = [...outputs];
      await open();

      dragSelect(raw(), 20, 23);

      const [note, ...more] = within(card()).getAllByRole("note");
      expect(note).toHaveTextContent(NOTE[language]);
      expect(more).toEqual([]);
      expect(note && note.compareDocumentPosition(raw()) & 4).toBe(4);
      // Only the ticks can be pressed: no types, no list and no builder.
      expect(within(card()).getAllByRole("button")).toEqual(ticks());
      expect(ticks()).toHaveLength(count);
      expect(within(card()).queryByRole("textbox")).toBeNull();
      expect(screen.queryByTestId("ws-question-card")).toBeNull();
      await userEvent.click(firstTick());
      expect(firstTick()).toHaveAttribute("aria-pressed", "true");
    },
  );

  it("[04-02-S466] 沒設定對話串欄位就不帶入標記, and says nothing, also when 「無法判定」 is taken back", async () => {
    backend.outputTypes = [SEQUENCE, SINGLE];
    backend.prefills = () => [
      {
        outputType: SEQUENCE.key,
        value: { shape: "spans", value: [mark, { ...mark, end: 999 }, { ...mark, label: "x" }] },
      },
      { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
    ];
    await open();
    const nothingBrought = () => {
      expect(chosen()).toEqual(["positive"]);
      expect(card()).not.toHaveTextContent(/預標記|標記無法定位|其他標記重疊/);
    };
    nothingBrought();

    await userEvent.click(firstTick());
    await userEvent.click(firstTick());

    nothingBrought();
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    expect(lastSent(backend)).toBeNull();
  });

  it("沒設定對話串欄位時用無法判定送出", async () => {
    await open();
    await userEvent.click(firstTick());
    await userEvent.type(reason(), "還沒設定");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");

    expect(writesOf(backend).at(-1)?.sent?.outputs).toEqual([
      { outputType: SEQUENCE.key, value: null, bypassed: true, bypassReason: "還沒設定" },
    ]);
  });

  it("整合預覽的兩顆勾選連在一起: the entities' reason goes for the relations, and is submitted for both", async () => {
    backend.outputTypes = [ENTITY, RELATION];
    await open();
    await userEvent.click(firstTick());

    expect(ticks()[1]).toHaveAttribute("aria-pressed", "true");
    expect(within(card()).getByTestId("bypass-linked-note")).toBeVisible();
    await userEvent.type(reason(), "還沒設定");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");
    expect(
      writesOf(backend)
        .at(-1)
        ?.sent?.outputs.map(({ bypassed, bypassReason }) => [bypassed, bypassReason]),
    ).toEqual([
      [true, "還沒設定"],
      [true, "還沒設定"],
    ]);
  });

  it("不能再改時那一句不出現, and the content can still be read", async () => {
    backend.changeable = false;
    backend.submitted.add(1);
    backend.stored.set(1, {
      status: "submitted",
      savedAt: "2026-12-23T06:05:00.000Z",
      version: 1,
      outputs: [
        { outputType: SEQUENCE.key, value: null, bypassed: true, bypassReason: "還沒設定" },
      ],
    });
    await open();

    expect(within(card()).queryByRole("note")).toBeNull();
    expect(raw().textContent).toBe(RAW);
  });
});

describe("別種原始內容", () => {
  it.each([
    ["lists", '[\n  [\n    "甲"\n  ],\n  [\n    "乙"\n  ]\n]'],
    ["texts", '[\n  "甲",\n  "乙"\n]'],
  ])("沒有物件的清單可以在原文上圈選 (a list of %s)", async (_name, text) => {
    backend.fields = () => [input("talk", text, "json")];
    await open();
    expect(screen.queryByTestId("raw-value")).toBeNull();
    expect(within(card()).queryByRole("note")).toBeNull();
    const start = text.indexOf("甲");

    dragSelect(within(card()).getByTestId("sequence-source-text"), start, start + 1);
    await userEvent.click(within(card()).getByRole("button", { name: "ORG" }));
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");

    expect(lastSent(backend)).toEqual({
      spans: [{ label: "ORG", text: "甲", start, end: start + 1 }],
    });
  });

  it("配對的一邊是物件陣列: both can only be read, and it is said once", async () => {
    backend.itemNames = ["前提", "假設"];
    backend.fields = () => [input("a", "台積電"), input("b", RAW, "raw_turns")];
    await open();

    expect(within(card()).getAllByRole("note")).toHaveLength(1);
    expect(within(card()).getAllByTestId("preview-segment")).toHaveLength(2);
    expect(card()).toHaveTextContent("台積電");
    expect(raw().textContent).toBe(RAW);
    await userEvent.click(firstTick());
    await userEvent.type(reason(), "還沒設定");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");
  });

  it("a pair whose other side is empty says that, and not to tick what cannot be submitted", async () => {
    backend.itemNames = ["前提", "假設"];
    backend.fields = () => [input("a", ""), input("b", RAW, "raw_turns")];
    await open();

    expect(card()).toHaveTextContent("這筆資料缺少「a」的內容，無法送出，請回報專案負責人");
    expect(within(card()).queryByRole("note")).toBeNull();
  });
});
