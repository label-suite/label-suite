/**
 * The question (spec 04-02 §題目怎麼呈現, §進不來的時候 第 5 條;
 * annotation-workspace-open ui-design §中欄：題目): the background first, then the
 * input, whole and only as text; and what stands there instead.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { QuestionArea } from "./question-card";

const READ_ONLY = "目前只能閱讀題目，還不能作答。";
const INCOMPLETE = "任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。";

function field(name: string, overrides: Partial<ItemFieldData> = {}): ItemFieldData {
  return { name, role: "input", format: "text", text: `CANARY-${name}`, ...overrides };
}

function renderFields(...fields: ItemFieldData[]) {
  return render(<QuestionArea question={{ kind: "ready", fields, confirmed: true }} />);
}

const card = () => screen.getByTestId("ws-question-card");

describe("題目的順序與全文", () => {
  it("shows the background first, then each input under its name, whole", () => {
    const long = `第一行\n第二行 ${"無空白".repeat(1700)}`;
    renderFields(
      field("premise", { text: long }),
      field("source", { role: "evidence" }),
      field("hypothesis"),
    );

    expect(
      within(card())
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["背景參考 (Evidence)", "原始文本"]);
    expect(card().textContent).toMatch(/source.*CANARY-source.*原始文本.*premise.*hypothesis/s);
    expect(card().textContent).toContain(long);
    expect(card()).not.toHaveTextContent("…");
    expect(screen.getByRole("group", { name: "premise" })).toBeVisible();
    expect(screen.getByRole("group", { name: "hypothesis" })).toBeVisible();
  });

  it("does not name a single input, and has no empty block without a background", () => {
    renderFields(field("text"));

    expect(within(card()).getAllByRole("heading")).toHaveLength(1);
    expect(within(card()).getByRole("heading", { level: 2, name: "原始文本" })).toBeVisible();
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByRole("region", { name: /背景參考/ })).toBeNull();
    expect(card().textContent).toBe("原始文本CANARY-text");
  });

  it("has no input title when the task has only a background", () => {
    renderFields(field("source", { role: "evidence" }));

    expect(
      within(card())
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["背景參考 (Evidence)"]);
  });

  it("內容只當文字: nothing of it becomes markup or a link", () => {
    const hostile = "<img src=x onerror=alert(1)> https://example.com";
    renderFields(
      field("text", { text: hostile }),
      field("note", { role: "evidence", text: hostile }),
    );

    for (const text of screen.getAllByTestId("ws-field-text"))
      expect(text.textContent).toBe(hostile);
    expect(card().querySelector("img, a, script")).toBeNull();
  });

  it("不是文字與沒有內容的欄位: raw as it came, and 「沒有內容」 under the name", () => {
    const raw = '{\n  "city": "臺北",\n  "rating": 4.10\n}';
    renderFields(
      field("restaurant", { role: "evidence", format: "json", text: raw }),
      field("note", { role: "evidence", text: "" }),
      field("text"),
    );

    const [json, none] = screen.getAllByTestId("ws-field-text");
    expect(json?.textContent).toBe(raw);
    expect(json).toHaveClass("font-mono");
    expect(screen.getByText("note")).toBeVisible();
    expect(none).toHaveTextContent("沒有內容");
    expect(card()).not.toHaveTextContent("[object Object]");
  });
});

describe("還不能作答的說明", () => {
  it("stands under the question, is a note and not an alert, and nothing can be answered", () => {
    renderFields(field("text"));

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(READ_ONLY);
    expect(card().compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/儲存草稿|送出標記/)).toBeNull();
    expect(document.querySelector("input, textarea, select")).toBeNull();
  });
});

describe("[04-02-S05] 輸出類型是空的要擋", () => {
  it("shows the one sentence, with no question, no note and no control", () => {
    render(<QuestionArea question={{ kind: "incomplete" }} />);

    expect(screen.getByRole("alert").textContent).toBe(INCOMPLETE);
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    expect(screen.queryByText(READ_ONLY)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says it in English, too", async () => {
    await changeInterfaceLanguage("en");
    render(<QuestionArea question={{ kind: "incomplete" }} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The task settings are incomplete. There is nothing to answer, so you cannot submit for now. Contact the project leader.",
    );
  });
});

describe("載入中與失敗", () => {
  it("keeps the card while the question is read, with nothing readable in it", () => {
    render(<QuestionArea question={{ kind: "loading" }} />);

    expect(card()).toHaveAttribute("aria-busy", "true");
    expect(card().textContent).toBe("");
    expect(screen.getByTestId("ws-question-skeleton")).toHaveAttribute("aria-hidden", "true");
  });

  it("says in the card that this one could not be read, and reads it again on 「重試」", async () => {
    const retry = vi.fn();
    render(<QuestionArea question={{ kind: "failed", retry, retrying: false }} />);

    expect(within(card()).getByRole("alert")).toHaveTextContent("這一筆載入失敗");
    expect(card()).not.toHaveTextContent("沒有內容");
    await userEvent.click(within(card()).getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
