/**
 * A dialogue in the question on the workspace's real route (dialogue-answering
 * 9.1; spec annotation-dialogue 「一則發言一列而且全部都在」「回覆另一則的縮排一層」
 * 「同一位發言者永遠同一個顏色」). Marking in it has a test of its own. MSW only
 * drives the screen.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import {
  ENTITY,
  FREE_TEXT,
  RELATION,
  SEQUENCE,
  dialogue,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { openAt } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  lastSent,
  noticed,
  open,
  press,
  saveButton,
  submitButton,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const question = () => screen.getByTestId("ws-question-card");
const rows = () => within(question()).queryAllByTestId("dialogue-thread-row");
const inRows = (testId: string) =>
  rows().map((row) => within(row).queryByTestId(testId)?.textContent ?? null);
const displayButtons = () =>
  screen.queryAllByRole("button", {
    name: /^(顯示已標實體|純文字|Show marked entities|Plain text)$/,
  });

describe("對話串在題目卡", () => {
  it("單選任務的對話串在題目卡: a row for each turn, whole and with its line breaks", async () => {
    backend.fields = () => [
      dialogue("talk", [
        { text: "這台咖啡機\n好用嗎？", speaker: "阿明", number: "u1" },
        { text: "<b>好用</b>", speaker: "小美", number: "u2" },
      ]),
    ];
    await open();

    expect(inRows("dialogue-speaker")).toEqual(["阿明", "小美"]);
    expect(inRows("dialogue-utt-id")).toEqual(["#u1", "#u2"]);
    expect(inRows("dialogue-text")).toEqual(["這台咖啡機\n好用嗎？", "<b>好用</b>"]);
    expect(card()).not.toHaveTextContent("好用");
  });

  it("[04-02-S454] 題目卡的對話串沒有顯示按鈕", async () => {
    backend.fields = () => [dialogue("talk", ["嗨", "你好"])];
    await open();

    expect(rows()).toHaveLength(2);
    expect(displayButtons()).toEqual([]);
  });

  it("[04-02-S457] 沒有發言編號就用第幾則: shows the number the platform gives", async () => {
    backend.fields = () => [dialogue("talk", ["嗨", { text: "你好", number: "2" }])];
    await open();

    expect(inRows("dialogue-utt-id")[1]).toBe("#2");
  });

  it.each([
    ["zh-TW", "跨發言 · 回應 #u1"],
    ["en", "Cross-turn · replies to #u1"],
  ] as const)("[04-02-S125] 回應標記與縮排 (%s)", async (language, tag) => {
    await changeInterfaceLanguage(language);
    backend.fields = () => [
      dialogue("talk", [
        { text: "好用嗎？", number: "u1" },
        { text: "好用", number: "u2", replyTo: "u1" },
        { text: "@阿明 再說", number: "u3" },
      ]),
    ];
    await open();

    expect(inRows("dialogue-reply-tag")).toEqual([null, tag, null]);
    expect(rows().map((row) => row.classList.contains("pl-(--space-xl)"))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("[04-02-S451] 換到另一筆顏色也不變", async () => {
    const by = (speaker: string) => ({ text: "嗨", speaker });
    backend.fields = (n) => [
      dialogue("talk", n === 1 ? [by("王小明")] : [by("甲"), by("乙"), by("王小明")]),
    ];
    const colour = (row: number) =>
      within(rows()[row] ?? question())
        .getByTestId("dialogue-avatar")
        .style.getPropertyValue("--avatar-color");
    await open(1);
    const first = colour(0);
    await press("下一筆");
    await screen.findByText("乙", { selector: "[data-testid=dialogue-speaker]" });

    expect(first).not.toBe("");
    expect(colour(2)).toBe(first);
  });
});

describe("沒有文字的發言", () => {
  it.each([
    ["zh-TW", "沒有內容"],
    ["en", "No content"],
  ] as const)("[04-02-S464] 沒有文字的發言寫沒有內容 (%s)", async (language, none) => {
    await changeInterfaceLanguage(language);
    backend.outputTypes = [SEQUENCE];
    backend.fields = () => [dialogue("talk", ["嗨", "", ""])];
    openAt(workspaceUrl(1));
    await screen.findByText("嗨");

    const all = screen.getAllByTestId("dialogue-thread-row");
    expect(all.map((row) => within(row).getByTestId("dialogue-utt-id").textContent)).toEqual([
      "#1",
      "#2",
      "#3",
    ]);
    expect(all.map((row) => within(row).getByTestId("dialogue-text").textContent)).toEqual([
      "嗨",
      none,
      none,
    ]);
    expect(displayButtons()).toHaveLength(2);
    dragSelect(within(card()).getByText("嗨"), 0, 1);
    await userEvent.click(within(card()).getByRole("button", { name: "ORG" }));
    expect(within(card()).getByTestId("sequence-span")).toHaveTextContent("嗨");
  });

  it.each([
    ["zh-TW", "沒有內容"],
    ["en", "No content"],
  ] as const)("[04-02-S468] 整串沒有文字只寫一次沒有內容 (%s)", async (language, none) => {
    await changeInterfaceLanguage(language);
    backend.outputTypes = [SEQUENCE];
    backend.prefills = () => [];
    backend.fields = () => [dialogue("talk", [])];
    await open();

    expect(screen.getAllByText(none)).toHaveLength(1);
    expect(screen.queryAllByTestId("dialogue-thread-row")).toEqual([]);
    expect(screen.queryAllByTestId("dialogue-utt-id")).toEqual([]);
    expect(displayButtons()).toEqual([]);
    // No types and no builder: only 「無法判定」 can be pressed, and nothing says why.
    const [tick, ...others] = within(card()).getAllByRole("button");
    expect(others).toEqual([]);
    expect(within(card()).queryByRole("note")).toBeNull();
    if (tick === undefined) throw new Error("no tick");
    await userEvent.click(tick);
    await userEvent.type(within(card()).getByRole("textbox"), "沒有字");
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(writesOf(backend).at(-1)).toMatchObject({
        part: "submission",
        sent: { outputs: [{ value: null, bypassed: true, bypassReason: "沒有字" }] },
      });
    });
  });

  it("整串沒有文字時, what came without a place is still seen, counted, and can be deleted", async () => {
    backend.outputTypes = [ENTITY, RELATION];
    const entity = { label: "ORG", segment: null, utterance: null, start: null, end: null };
    const part = (text: string) => ({ text, position: null, utterance: null });
    backend.prefills = () => [
      {
        outputType: ENTITY.key,
        value: { shape: "spans", value: ["台北", "高雄"].map((text) => ({ ...entity, text })) },
      },
      {
        outputType: RELATION.key,
        value: {
          shape: "triples",
          value: ["甲", "丙"].map((first) => ({
            first: part(first),
            relation: part("在"),
            second: part("乙"),
            relationType: null,
          })),
        },
      },
    ];
    backend.fields = () => [dialogue("talk", [])];
    await open();

    expect(card()).toHaveTextContent("有 2 個標記無法定位到單一發言位置，未標示");
    const triples = () => within(card()).queryAllByTestId("relation-triple-row");
    expect(triples()).toHaveLength(2);
    expect(within(card()).queryByRole("button", { name: "ORG" })).toBeNull();
    expect(within(card()).queryByRole("button", { name: "E1/Arg1" })).toBeNull();
    const remove = async (words: string) => {
      const row = within(card())
        .getAllByRole("listitem")
        .find((each) => each.textContent.includes(words));
      if (row === undefined) throw new Error(`no row says ${words}`);
      await userEvent.click(within(row).getByRole("button", { name: "刪除" }));
    };
    await remove("台北");
    expect(card()).not.toHaveTextContent("台北");
    expect(screen.getByTestId("ws-answer-status")).toHaveTextContent("已刪除 ORG「台北」，共 1 筆");
    await remove("甲");
    expect(triples()).toHaveLength(1);
    expect(screen.getByTestId("ws-answer-status")).toHaveTextContent("已刪除三元組，共 1 筆");
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    const last = () => writesOf(backend).at(-1);
    const left = [
      { spans: [{ label: "ORG", text: "高雄" }] },
      { triples: [{ subject: { text: "丙" }, relation: { text: "在" }, object: { text: "乙" } }] },
    ];
    expect(last()?.sent?.outputs.map(({ value }) => value)).toEqual(left);
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(last()?.part).toBe("submission");
    });
    expect(last()?.sent?.outputs.map(({ value }) => value)).toEqual(left);
  });

  it("只有一則有文字就照常列出; a text of blanks is a text", async () => {
    backend.fields = (n) => [dialogue("talk", ["", n === 1 ? "嗨" : "   ", "", ""])];
    await open(1);
    expect(inRows("dialogue-text")).toEqual(["沒有內容", "嗨", "沒有內容", "沒有內容"]);
    await press("下一筆");
    await screen.findByText("沒有內容", { selector: "li:nth-child(1) p" });

    expect(inRows("dialogue-text")).toEqual(["沒有內容", "   ", "沒有內容", "沒有內容"]);
  });
});

describe("別的地方", () => {
  it("is in the question of a free text as well, without the two buttons", async () => {
    backend.outputTypes = [FREE_TEXT];
    backend.fields = () => [dialogue("talk", [{ text: "嗨", speaker: "阿明" }])];
    await open();

    expect(within(card()).getAllByTestId("dialogue-thread-row")).toHaveLength(1);
    expect(within(card()).getByTestId("dialogue-speaker")).toHaveTextContent("阿明");
    expect(displayButtons()).toEqual([]);
  });

  it("那一筆是一段文字: is shown and marked like any text, and no turn is stored", async () => {
    backend.outputTypes = [ENTITY];
    backend.fields = () => [input("talk", "台積電今天開會")];
    await open();
    expect(screen.queryAllByTestId("dialogue-thread-row")).toEqual([]);
    expect(displayButtons()).toEqual([]);

    dragSelect(within(card()).getByTestId("sequence-source-text"), 0, 3);
    await userEvent.click(within(card()).getByRole("button", { name: "ORG" }));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(lastSent(backend)).toEqual({
      spans: [{ label: "ORG", text: "台積電", start: 0, end: 3 }],
    });
  });
});

describe("對話串鎖住時照樣能切顯示", () => {
  it.each([
    ["in_review", "此標記已進入審核"],
    ["finalized", "此標記結果已定稿"],
  ] as const)("%s: the view changes, and nothing can be marked or deleted", async (lock, title) => {
    backend.outputTypes = [ENTITY];
    backend.fields = () => [
      dialogue("talk", [
        { text: "台積電在台北", speaker: "阿明", number: "1" },
        { text: "是嗎", speaker: "小美", number: "2" },
      ]),
    ];
    backend.submitted.add(1);
    backend.stored.set(1, {
      status: "submitted",
      savedAt: "2026-12-22T02:00:00.000Z",
      version: 1,
      outputs: [
        {
          outputType: ENTITY.key,
          value: { spans: [{ label: "ORG", text: "台積電", start: 0, end: 3, utterance: 1 }] },
          bypassed: false,
          bypassReason: "",
        },
      ],
    });
    backend.locks.set(1, lock);
    await open();
    const notice = screen.getByRole("note", { name: title });
    const drawn = () => within(card()).queryAllByTestId("sequence-span").length;
    const listed = () => within(card()).getAllByRole("listitem").length;
    // Above the dialogue, as above any other question.
    const [first] = within(card()).getAllByTestId("dialogue-thread-row");
    if (first === undefined) throw new Error("no turn");
    expect(notice.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(drawn()).toBe(1);
    const before = listed();

    await press("純文字");
    expect(drawn()).toBe(0);
    await press("顯示已標實體");
    expect(drawn()).toBe(1);

    expect(within(card()).queryByRole("button", { name: /刪除/ })).toBeNull();
    expect(within(card()).queryByRole("button", { name: "ORG" })).toBeNull();
    const [, second] = within(card()).getAllByTestId("dialogue-text");
    if (second === undefined) throw new Error("no second turn");
    dragSelect(second, 0, 1);
    expect(within(card()).queryByTestId("dialogue-selection-tray")).toBeNull();
    expect(listed()).toBe(before);
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
    expect(writesOf(backend)).toEqual([]);
  });
});
