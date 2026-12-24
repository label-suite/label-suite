/**
 * The question (spec 04-02 §題目怎麼呈現;
 * annotation-workspace-open ui-design §中欄：題目): the background first, then the
 * input, whole and only as text.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { QuestionCard, type QuestionCardProps } from "./question-card";

function field(name: string, overrides: Partial<ItemFieldData> = {}): ItemFieldData {
  return { name, role: "input", format: "text", text: `CANARY-${name}`, turns: null, ...overrides };
}

function renderFields(...fields: ItemFieldData[]) {
  return render(<QuestionCard fields={fields} />);
}

const card = () => screen.getByTestId("ws-question-card");

/** The card as the task's settings ask for it. */
function renderCard(props: Partial<QuestionCardProps>) {
  return render(<QuestionCard fields={[field("text")]} {...props} />);
}

const premise = field("premise");
const hypothesis = field("hypothesis");
const evidence = field("source", { role: "evidence" });
const segments = () => screen.getAllByTestId("preview-segment");
const missing = (name: string) => `這筆資料缺少「${name}」的內容，無法送出，請回報專案負責人`;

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

describe("單筆與配對", () => {
  it("[04-02-S73] 單筆任務不出現雙欄: one 「原始文本」 without a name or a second column", () => {
    renderCard({ itemNames: [] });

    expect(card().textContent).toBe("原始文本CANARY-text");
    expect(screen.queryAllByTestId("preview-segment")).toHaveLength(0);
    expect(screen.queryByTestId("ws-item-pair")).toBeNull();
  });

  it("[04-02-S74] 配對任務的小標: two columns under the two names, in the fields' order", () => {
    renderCard({ fields: [premise, hypothesis], itemNames: ["前提", "假設"] });

    const pair = screen.getByTestId("ws-item-pair");
    expect(within(pair).getAllByRole("group")).toHaveLength(2);
    expect(within(pair).getByRole("group", { name: "前提" })).toHaveTextContent("CANARY-premise");
    expect(within(pair).getByRole("group", { name: "假設" })).toHaveTextContent(
      "CANARY-hypothesis",
    );
    expect(segments().map((segment) => segment.firstChild?.textContent)).toEqual(["前提", "假設"]);
  });

  it("[04-02-S76] 項目對名稱缺值時回退: a blank name gives way to its field's", () => {
    renderCard({ fields: [premise, hypothesis], itemNames: ["", " "] });

    expect(segments().map((segment) => segment.firstChild?.textContent)).toEqual([
      "premise",
      "hypothesis",
    ]);
  });

  it("配對任務缺一邊要擋: no pair at all, and which field has nothing", async () => {
    renderCard({
      fields: [evidence, premise, field("hypothesis", { text: "" })],
      itemNames: ["前提", "假設"],
    });

    expect(screen.getByRole("alert").textContent).toBe(missing("hypothesis"));
    expect(screen.queryAllByTestId("preview-segment")).toHaveLength(0);
    expect(card()).not.toHaveTextContent("CANARY-premise");
    expect(card()).not.toHaveTextContent("沒有內容");
    expect(screen.getByRole("region", { name: "背景參考 (Evidence)" })).toBeVisible();

    await changeInterfaceLanguage("en");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This item has no content in “hypothesis”, so it cannot be submitted. Tell the project leader.",
    );
  });

  it("兩段都缺就兩則: both fields are named and only the first is read out", () => {
    renderCard({
      fields: [field("premise", { text: " \n" }), field("hypothesis", { text: "" })],
      itemNames: ["", ""],
    });

    expect(screen.getByRole("alert").textContent).toBe(missing("premise"));
    expect(screen.getAllByTestId("ws-missing-content").map((each) => each.textContent)).toEqual([
      missing("premise"),
      missing("hypothesis"),
    ]);
  });
});

describe("哪些要顯示", () => {
  it("[04-02-S78] 其餘七種由通用卡呈現: the background comes first and nothing in it can be used", () => {
    renderCard({ fields: [field("text"), evidence] });

    expect(card().textContent).toBe("背景參考 (Evidence)sourceCANARY-source原始文本CANARY-text");
    expect(card().querySelector("button, input, textarea, select, a")).toBeNull();
  });

  it("keeps only the background when a control shows the input itself", () => {
    renderCard({ fields: [field("text"), evidence], showsInput: false });

    expect(card().textContent).toBe("背景參考 (Evidence)sourceCANARY-source");
  });

  it("[04-02-S79] 不重複顯示兩張背景參考: a control that shows both leaves no card behind", () => {
    renderCard({ fields: [field("text"), evidence], showsInput: false, showsEvidence: false });

    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    expect(document.body.textContent).toBe("");
  });

  it("has no empty card when a control shows the input and there is no background", () => {
    renderCard({ showsInput: false });

    expect(screen.queryByTestId("ws-question-card")).toBeNull();
  });

  it("[04-02-S80] 沒指定就不顯示空區塊: nothing says 背景參考", () => {
    renderCard({});

    expect(document.body).not.toHaveTextContent("背景參考");
  });

  it("[04-02-S322] 題目與背景參考全文呈現: 2,000 and 3,000 characters down to the last one", () => {
    const text = `${"題".repeat(1999)}終`;
    const background = `${"背".repeat(2999)}尾`;
    renderCard({
      fields: [field("text", { text }), field("source", { role: "evidence", text: background })],
    });

    expect(screen.getAllByTestId("ws-field-text").map((each) => each.textContent)).toEqual([
      background,
      text,
    ]);
    expect(card()).not.toHaveTextContent(/…|展開/);
  });
});
