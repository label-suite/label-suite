/**
 * The preview's shared parts (spec task-label-config 「預覽的文字只取輸入欄位」
 * 「通用輸入區塊與背景依輸出類型的宣告」「預覽的先後與標題固定」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { CONFIRMED_DIALOGUE, chosenOf, previewRecord } from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel } from "./label-preview-panel";
import {
  expectPreviewTitle,
  gapAround,
  itemTitles,
  PAIR_RECORD,
} from "./span-previews.test-helper";

function renderPreview(keys: string[], record: PreviewRecord | null = null, inputFieldCount = 1) {
  return render(
    <LabelPreviewPanel
      chosen={chosenOf(keys)}
      record={record}
      inputFieldCount={inputFieldCount}
      locale="zh-TW"
    />,
  );
}

function genericBlock(): HTMLElement {
  return screen.getByTestId("generation-input-preview");
}

function previewKinds(): (string | null)[] {
  return Array.from(document.querySelectorAll("[data-preview]"), (node) =>
    node.getAttribute("data-preview"),
  );
}

describe("LabelPreviewPanel", () => {
  it("[03-02-S79] shows the sample text under 原始文本 before any dataset", () => {
    renderPreview(["single_label"]);

    expect(screen.getByRole("heading", { name: "標記預覽" })).toBeInTheDocument();
    expect(within(genericBlock()).getByRole("heading", { name: "原始文本" })).toBeInTheDocument();
    expect(
      within(genericBlock()).getByText("這是一段範例文本，請依目前設定完成標記。"),
    ).toBeInTheDocument();
  });

  it("[03-02-S80] shows the Input column's first value", () => {
    renderPreview(
      ["single_label"],
      previewRecord({ text: "這家餐廳的服務很好" }, { text: "input" }),
    );

    expect(within(genericBlock()).getByText("這家餐廳的服務很好")).toBeInTheDocument();
  });

  it("[03-02-S82] has no generic block when a chosen type shows the input itself", () => {
    renderPreview(["free_text"], previewRecord({ text: "原文" }, { text: "input" }));

    expect(screen.queryByTestId("generation-input-preview")).toBeNull();
  });

  it("[03-02-S83] puts the generic block on top, a rule, then the single label preview", () => {
    renderPreview(["single_label"], previewRecord({ text: "原文" }, { text: "input" }));

    const frame = genericBlock().parentElement;
    const children = Array.from(frame?.children ?? []);
    expect(children[0]).toBe(genericBlock());
    expect(children[1]).toHaveAttribute("data-slot", "separator");
    expect(children[2]).toHaveAttribute("data-preview", "single_choice");
    expect(
      within(children[2] as HTMLElement).getByRole("heading", { name: "單一標籤" }),
    ).toBeInTheDocument();
  });

  it("[03-02-S84] shows no background for single label even with an Evidence column", () => {
    renderPreview(
      ["single_label"],
      previewRecord({ text: "t", context: "背景" }, { text: "input", context: "evidence" }),
    );

    expect(screen.queryByText("背景參考 (Evidence)")).toBeNull();
    expect(screen.queryByText("背景")).toBeNull();
  });

  it("[03-02-S85] shows free text's background on top, one titled block per Evidence column", () => {
    renderPreview(
      ["free_text"],
      previewRecord(
        { text: "t", context: "背景一", source: "背景二" },
        { text: "input", context: "evidence", source: "evidence" },
      ),
    );

    const evidence = screen.getByTestId("generation-evidence-preview");
    expect(evidence.parentElement?.firstElementChild).toBe(evidence);
    expect(
      within(evidence).getByRole("heading", { name: "背景參考 (Evidence)" }),
    ).toBeInTheDocument();
    expect(within(evidence).getByText("context")).toBeInTheDocument();
    expect(within(evidence).getByText("背景一")).toBeInTheDocument();
    expect(within(evidence).getByText("source")).toBeInTheDocument();
    expect(within(evidence).getByText("背景二")).toBeInTheDocument();
  });

  it("[03-02-S86] draws no background block without an Evidence column", () => {
    renderPreview(["free_text"], previewRecord({ text: "t" }, { text: "input" }));

    expect(screen.queryByTestId("generation-evidence-preview")).toBeNull();
    expect(screen.queryByText("背景參考 (Evidence)")).toBeNull();
  });

  it("[03-02-S173] 預覽的先後固定: single label before free text whatever the tick order", () => {
    renderPreview(["free_text", "single_label"]);

    expect(previewKinds()).toEqual(["single_choice", "free_text"]);
  });

  it("序列標註與自由文字沒有卡片標題: only single label has a title", () => {
    renderPreview(["free_text", "single_label", "sequence_tagging"]);

    expect(previewKinds()).toEqual(["span_tagging", "single_choice", "free_text"]);
    expect(
      screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent),
    ).toEqual(["單一標籤"]);
  });

  it("項目對的兩個小標: shows 原始文本 once, the two blocks titled by their columns", () => {
    renderPreview(
      ["single_label"],
      previewRecord(
        { premise: "前提", hypothesis: "假設" },
        { premise: "input", hypothesis: "input" },
      ),
      2,
    );

    expect(within(genericBlock()).getAllByRole("heading", { name: "原始文本" })).toHaveLength(1);
    const titles = within(genericBlock()).getAllByText(/^(premise|hypothesis)$/);
    expect(titles.map((title) => title.textContent)).toEqual(["premise", "hypothesis"]);
  });

  it("titles an item pair 句子 A and 句子 B before any dataset", () => {
    renderPreview(["single_label"], null, 2);

    expect(within(genericBlock()).getByText("句子 A")).toBeInTheDocument();
    expect(within(genericBlock()).getByText("句子 B")).toBeInTheDocument();
  });

  it("draws an item pair's blocks as named groups, with no segment number", () => {
    renderPreview(["single_label"], null, 2);

    const groups = within(genericBlock()).getAllByRole("group");
    expect(groups.map((group) => group.getAttribute("data-testid"))).toEqual([
      "preview-segment",
      "preview-segment",
    ]);
    expect(within(genericBlock()).getByRole("group", { name: "句子 A" })).toBe(groups[0]);
    expect(genericBlock().textContent).toBe(
      `原始文本${["句子 A", "句子 B"].map((name) => `${name}這是一段範例文本，請依目前設定完成標記。`).join("")}`,
    );
  });

  it.each([
    ["序列標註", ["sequence_tagging"]],
    ["實體辨識", ["entity_recognition"]],
    ["關係識別", ["relation_identification"]],
    ["整合預覽", ["entity_recognition", "relation_identification"]],
  ])("四種預覽都分兩塊: %s has two for a pair and one for a single item", (_name, keys) => {
    const { unmount } = renderPreview(keys, PAIR_RECORD, 2);
    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    expect(screen.getByText("王小明睡著了")).toBeInTheDocument();
    expect(screen.getByText("小明今天住在台北")).toBeInTheDocument();
    unmount();

    renderPreview(keys, previewRecord({ text: "王小明睡著了" }, { text: "input" }));

    expect(itemTitles()).toEqual([]);
    expect(screen.queryByTestId("preview-segment")).toBeNull();
    expect(screen.getAllByText("王小明睡著了")).toHaveLength(1);
  });

  it("單一項目的通用輸入區塊沒有小標", () => {
    renderPreview(["single_label"]);

    expect(within(genericBlock()).queryByRole("group")).toBeNull();
    expect(within(genericBlock()).queryByTestId("preview-item-name")).toBeNull();
  });

  it("對話串一則一列且根發言不縮排: one row per turn, a reply indented, a null reply a root", () => {
    const turns = [
      { utt_id: "u1", speaker: "A", text: "你好", reply_to: null },
      { utt_id: "u2", speaker: "B", text: "嗨", reply_to: null },
      { utt_id: "u3", speaker: "A", text: "最近好嗎", reply_to: "u2" },
    ];
    renderPreview(
      ["single_label"],
      previewRecord({ turns }, { turns: "input" }, CONFIRMED_DIALOGUE),
    );

    const rows = screen.getAllByTestId("dialogue-thread-row");
    expect(rows.map((row) => row.textContent)).toEqual(["u1A你好", "u2B嗨", "u3A最近好嗎"]);
    expect(rows.map((row) => row.getAttribute("data-root"))).toEqual(["true", "true", "false"]);
    expect(rows[1]?.className).toBe(rows[0]?.className);
  });

  it("對話串超過 50 則時註明只顯示前 50 則: 50 rows and 「…還有 30 則發言未顯示」", () => {
    const turns = Array.from({ length: 80 }, (_, i) => ({
      utt_id: `u${String(i)}`,
      speaker: "A",
      text: `t${String(i)}`,
      reply_to: null,
    }));
    renderPreview(
      ["single_label"],
      previewRecord({ turns }, { turns: "input" }, CONFIRMED_DIALOGUE),
    );

    expect(screen.getAllByTestId("dialogue-thread-row")).toHaveLength(50);
    expect(screen.getByText("…還有 30 則發言未顯示")).toBeInTheDocument();
  });

  it("沒有確認成對話串的物件陣列照原始內容呈現: a declined dialogue shows the JSON, not 「你好」 alone", () => {
    const turns = [{ speaker: "A", text: "你好" }];
    renderPreview(
      ["single_label"],
      previewRecord({ turns }, { turns: "input" }, { ...CONFIRMED_DIALOGUE, declined: true }),
    );

    expect(
      within(genericBlock()).getByText(JSON.stringify(turns, null, 2), {
        normalizer: (text) => text,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("dialogue-thread-row")).toBeNull();
  });

  it("偵測不到對話串的物件陣列照原始內容呈現: shows the formatted JSON", () => {
    renderPreview(["single_label"], previewRecord({ meta: [{ score: 1 }] }, { meta: "input" }));

    expect(
      within(genericBlock()).getByText(JSON.stringify([{ score: 1 }], null, 2), {
        normalizer: (text) => text,
      }),
    ).toBeInTheDocument();
  });

  it("放不下的欄位明說無法預覽: an omitted input says it cannot be previewed", () => {
    const record = previewRecord({ text: "有值" }, { text: "input" });
    renderPreview(["single_label"], { ...record, firstRecord: { columns: ["text"], view: null } });

    expect(within(genericBlock()).getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
    expect(
      within(genericBlock()).queryByText("這是一段範例文本，請依目前設定完成標記。"),
    ).toBeNull();
  });

  it("長文字截斷: shows the first 500 characters and 「…」", () => {
    renderPreview(["single_label"], previewRecord({ text: "字".repeat(800) }, { text: "input" }));

    expect(within(genericBlock()).getByText(`${"字".repeat(500)}…`)).toBeInTheDocument();
  });

  it("draws the titles of the input, the background and a type alike", () => {
    renderPreview(["single_label"], previewRecord({ text: "原文" }, { text: "input" }));
    expectPreviewTitle(screen.getByRole("heading", { level: 4, name: "原始文本" }));
    const type = screen.getByRole("heading", { level: 4, name: "單一標籤" });
    expectPreviewTitle(type);
    expect(gapAround(type)).toEqual(["gap-4.5"]);
  });

  it("puts the input's title 16px above one text and 8px above an item pair's", () => {
    const { unmount } = renderPreview(["single_label"]);
    expect(plainClasses(genericBlock(), /^gap-/)).toEqual(["gap-(--space-md)"]);
    unmount();

    renderPreview(["single_label"], PAIR_RECORD, 2);
    expect(plainClasses(genericBlock(), /^gap-/)).toEqual(["gap-(--space-sm)"]);
  });

  it("puts no rule under the background, one between the input and the types", () => {
    renderPreview(
      ["free_text", "single_label"],
      previewRecord({ text: "t", context: "背景" }, { text: "input", context: "evidence" }),
    );

    const evidence = screen.getByTestId("generation-evidence-preview");
    expectPreviewTitle(within(evidence).getByRole("heading", { level: 4 }));
    expect(evidence.nextElementSibling).not.toHaveAttribute("data-slot", "separator");
    const kinds = Array.from(evidence.parentElement?.children ?? [], (child) =>
      child.getAttribute("data-slot"),
    );
    expect(kinds.filter((kind) => kind === "separator")).toHaveLength(1);
  });

  it("titles the panel in 13px semibold, 6px above its note and the panel, 12px 16px and 10px inside", () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["single_label"])}
        record={null}
        inputFieldCount={1}
        locale="zh-TW"
        note="說明"
      />,
    );

    const title = screen.getByRole("heading", { level: 3, name: "標記預覽" });
    expect(title).toHaveClass(
      "text-(length:--text-meta)",
      "leading-(--leading-body-zh)",
      "font-semibold",
      "text-foreground",
    );
    expect(gapAround(title)).toEqual(["gap-1.5"]);
    expect(plainClasses(screen.getByText("說明"), /^-?m[tby]?-/)).toEqual([]);
    const panel = genericBlock().parentElement;
    if (panel === null) throw new Error("no panel");
    expect(plainClasses(panel, /^p[xy]?-/)).toEqual(["px-(--space-md)", "py-3"]);
    expect(plainClasses(panel, /^gap-/)).toEqual(["gap-2.5"]);
  });

  it("frames the input, the background and a dialogue alike, 14px 16px inside", () => {
    const BOX = /^(?:border|rounded|bg|p[xy]?)(?:-|$)/;
    const FRAME = ["bg-card", "border", "border-border", "px-4", "py-3.5", "rounded-(--radius-md)"];
    const { unmount } = renderPreview(
      ["free_text"],
      previewRecord({ text: "原文", context: "背景" }, { text: "input", context: "evidence" }),
    );
    for (const name of ["原文", "背景"]) {
      const block = screen.getByText(name);
      expect(plainClasses(block, BOX)).toEqual(FRAME);
      expect(plainClasses(block, /^leading-/)).toEqual(["leading-(--leading-body)"]);
    }
    unmount();

    const turns = [{ utt_id: "u1", speaker: "A", text: "你好", reply_to: null }];
    renderPreview(
      ["single_label"],
      previewRecord({ turns }, { turns: "input" }, CONFIRMED_DIALOGUE),
    );
    expect(plainClasses(screen.getByTestId("dialogue-thread-preview"), BOX)).toEqual(FRAME);
  });
});
