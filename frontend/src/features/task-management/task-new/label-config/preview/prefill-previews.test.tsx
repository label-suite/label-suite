/**
 * Each preview started from the dataset prefill, with the seeded settings on
 * the panel (ui-design §從資料集帶入; design D7; spec task-label-config
 * 「從資料集帶入預設值」「預標記位置超出原文只拒那一筆」「帶入的資料錯誤」).
 * Every case runs the page's own pipeline: scan, merge, plan, position check.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { PrefilledStepTwo, type PrefilledStepTwoProps } from "../prefilled-step-two.test-helper";

function renderPrefilled(props: PrefilledStepTwoProps) {
  return render(<PrefilledStepTwo {...props} />);
}

const next = () => screen.getByRole("button", { name: "下一步" });
const blocker = () => screen.queryByTestId("step-two-blocker");
const preview = (name: string) => screen.getByRole("region", { name });
const marks = () =>
  screen.queryAllByTestId("sequence-span").map((node) => [node.dataset.label, node.textContent]);
const rejections = () =>
  screen.queryAllByTestId("sequence-span-prefill-error").map((node) => node.textContent);

const span = (start: number, end: number, label: string) => ({ start, end, label });
const SPAN_ROLES = { text: "input", spans: "output" } as const;

describe("span previews from the prefill", () => {
  it("序列標註依位置落位: 王小明 is PER and 台北 is LOC, both listed", () => {
    renderPrefilled({
      records: [
        { text: "王小明在台北", spans: [span(0, 3, "PER"), span(4, 6, "LOC")] },
        { text: "其他", spans: [] },
      ],
      roles: SPAN_ROLES,
      keys: ["sequence_tagging"],
    });

    expect(marks()).toEqual([
      ["PER", "王小明"],
      ["LOC", "台北"],
    ]);
    const list = within(preview("序列標註")).getAllByRole("listitem");
    expect(list.map((row) => row.textContent)).toEqual([
      expect.stringContaining("王小明(0, 3)"),
      expect.stringContaining("台北(4, 6)"),
    ]);
    expect(rejections()).toEqual([]);
  });

  it("[03-02-S162] rejects only the span past the text, lists it under the text, and does not block", () => {
    renderPrefilled({
      records: [
        { text: "一二三四五六七八九十", spans: [span(0, 2, "PER"), span(8, 15, "LOC")] },
        { text: "其他", spans: [] },
      ],
      roles: SPAN_ROLES,
      keys: ["sequence_tagging"],
    });

    expect(marks()).toEqual([["PER", "一二"]]);
    expect(rejections()).toEqual(["預標記 offset (8, 15) 超出文本範圍，已略過該筆。"]);
    expect(screen.getByTestId("prefill-error-list")).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it("起點不小於終點也只拒那一筆: 5–5 is rejected, PER still loads", () => {
    renderPrefilled({
      records: [
        { text: "一二三四五六七八九十", spans: [span(0, 2, "PER"), span(5, 5, "LOC")] },
        { text: "其他", spans: [] },
      ],
      roles: SPAN_ROLES,
      keys: ["sequence_tagging"],
    });

    expect(marks()).toEqual([["PER", "一二"]]);
    expect(rejections()).toEqual(["預標記 offset (5, 5) 超出文本範圍，已略過該筆。"]);
  });

  it("項目對的預標記位置對到第一個輸入欄位: 0–2 on premise, 7–9 rejected, nothing on hypothesis", () => {
    renderPrefilled({
      records: [
        {
          premise: "甲乙丙丁戊己",
          hypothesis: "子丑寅卯辰巳午未",
          spans: [span(0, 2, "PER"), span(7, 9, "LOC")],
        },
        { premise: "a", hypothesis: "b", spans: [] },
      ],
      roles: { premise: "input", hypothesis: "input", spans: "output" },
      keys: ["sequence_tagging"],
      inputType: "item_pair",
    });

    expect(marks()).toEqual([["PER", "甲乙"]]);
    expect(rejections()).toEqual(["預標記 offset (7, 9) 超出文本範圍，已略過該筆。"]);
  });

  it("截斷之外的合法預標記只列在清單: 550–560 is listed, not drawn, not rejected", () => {
    renderPrefilled({
      records: [
        { text: "字".repeat(600), spans: [span(550, 560, "LOC")] },
        { text: "其他", spans: [] },
      ],
      roles: SPAN_ROLES,
      keys: ["sequence_tagging"],
    });

    expect(marks()).toEqual([]);
    expect(rejections()).toEqual([]);
    expect(within(preview("序列標註")).getByRole("listitem")).toHaveTextContent("(550, 560)");
  });

  it("starts the entity preview from the prefilled spans and lists the rejected ones", () => {
    renderPrefilled({
      records: [
        { text: "台積電董事長魏哲家", spans: [span(0, 3, "target"), span(6, 20, "aspect")] },
        { text: "其他", spans: [] },
      ],
      roles: SPAN_ROLES,
      keys: ["entity_recognition"],
    });

    expect(marks()).toEqual([["target", "台積電"]]);
    expect(rejections()).toEqual(["預標記 offset (6, 20) 超出文本範圍，已略過該筆。"]);
  });
});

const TRIPLE_TEXT = "吸菸導致肺癌";
const triple = (type: string | null) => ({
  e1: { start: 0, end: 2, text: "吸菸" },
  rel: "導致",
  e2: { start: 4, end: 6, text: "肺癌" },
  ...(type === null ? {} : { relation_type: type }),
});

describe("relation identification from the prefill", () => {
  it("[03-02-S134] (panel and preview) the types in first-seen order on the panel and in the triple's menu", async () => {
    renderPrefilled({
      records: ["causes", "part_of", "causes"].map((type) => ({
        text: TRIPLE_TEXT,
        relations: [triple(type)],
      })),
      roles: { text: "input", relations: "output" },
      keys: ["relation_identification"],
    });

    const removes = screen.getAllByRole("button", { name: /^移除 / });
    expect(removes.map((button) => button.getAttribute("aria-label"))).toEqual([
      "移除 causes",
      "移除 part_of",
    ]);
    const row = screen.getByTestId("relation-triple-row");
    expect(row).toHaveTextContent("類型：causes");
    await userEvent.setup().click(within(row).getByRole("button", { name: "類型" }));
    expect(
      within(screen.getByRole("dialog", { name: "類型" }))
        .getAllByRole("button")
        .map((option) => option.textContent),
    ).toEqual(["causes", "part_of"]);
  });

  it("lists a triple whose end is past the text as rejected, keeping the notice when none is left", () => {
    renderPrefilled({
      records: [
        {
          text: TRIPLE_TEXT,
          relations: [{ ...triple(null), e2: { start: 4, end: 9, text: "肺癌" } }],
        },
        { text: "其他", relations: [] },
      ],
      roles: { text: "input", relations: "output" },
      keys: ["relation_identification"],
    });

    expect(rejections()).toEqual(["預標記 offset (4, 9) 超出文本範圍，已略過該筆。"]);
    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
    expect(screen.getByRole("note")).toBeInTheDocument();
  });

  it("starts the unified preview from both prefilled columns", () => {
    renderPrefilled({
      records: [
        { text: TRIPLE_TEXT, spans: [span(0, 2, "target")], relations: [triple(null)] },
        { text: "其他", spans: [], relations: [] },
      ],
      roles: { text: "input", spans: "output", relations: "output" },
      keys: ["entity_recognition", "relation_identification"],
    });

    const block = preview("整合預覽");
    expect(within(block).getAllByTestId("sequence-span")).toHaveLength(1);
    expect(within(block).getByTestId("relation-triple-row")).toHaveTextContent("吸菸導致肺癌");
  });
});

describe("choice and dimension previews from the prefill", () => {
  it("[03-02-S131] (panel and preview) the options from the values, neg preselected", () => {
    renderPrefilled({
      records: ["neg", "pos", "neg", "neu"].map((sentiment) => ({ text: "t", sentiment })),
      roles: { text: "input", sentiment: "output" },
      keys: ["single_label"],
    });

    for (const name of ["neg", "pos", "neu"])
      expect(screen.getByDisplayValue(name)).toBeInTheDocument();
    expect(screen.queryByDisplayValue("positive")).toBeNull();
    const chips = within(within(preview("單一標籤")).getByRole("group")).getAllByRole("button");
    expect(chips.map((chip) => [chip.textContent, chip.getAttribute("aria-pressed")])).toEqual([
      ["neg", "true"],
      ["pos", "false"],
      ["neu", "false"],
    ]);
  });

  it("[03-02-S132] (panel and preview) the merged tree on the panel, only emotion › joy selected", () => {
    renderPrefilled({
      records: [
        { text: "t", labels: [["emotion", "joy"]] },
        { text: "t", labels: [["emotion", "anger"], ["topic"]] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });

    for (const name of ["emotion", "joy", "anger", "topic"])
      expect(screen.getAllByDisplayValue(name).length).toBeGreaterThan(0);
    expect(screen.queryByDisplayValue("surprise")).toBeNull();
    const block = preview("多標籤");
    expect(within(block).getByRole("button", { name: "移除 emotion › joy" })).toBeInTheDocument();
    expect(within(block).getByText("已選 1 個 — 選擇標籤")).toBeInTheDocument();
  });

  it("多標籤從一層清單帶入: joy and fear selected from the first record", () => {
    renderPrefilled({
      records: [
        { text: "t", labels: ["joy", "fear"] },
        { text: "t", labels: ["fear", "calm"] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });

    const block = preview("多標籤");
    expect(within(block).getByRole("button", { name: "移除 joy" })).toBeInTheDocument();
    expect(within(block).getByRole("button", { name: "移除 fear" })).toBeInTheDocument();
    expect(within(block).queryByRole("button", { name: "移除 calm" })).toBeNull();
  });

  it("keeps a preselection over the limit and says so below the trigger (S157)", async () => {
    const user = userEvent.setup();
    renderPrefilled({
      records: [
        { text: "t", labels: ["joy", "fear", "calm"] },
        { text: "t", labels: ["joy"] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });
    const limit = screen.getByRole("spinbutton", { name: /最多可選數量/ });

    await user.clear(limit);
    await user.type(limit, "2");

    const block = preview("多標籤");
    expect(
      within(block).getByText(
        "第 1 列「labels」預選 3 個標籤，超過最多可選數量（2），請調整資料或上限。",
      ),
    ).toBeInTheDocument();
    expect(within(block).getByText("已選 3 個 — 選擇標籤")).toBeInTheDocument();
    expect(next()).toBeDisabled();
  });

  it("[03-02-S158] says the row and column below the trigger, keeps the default tree and blocks", () => {
    renderPrefilled({
      records: [
        { text: "t", labels: ["joy"] },
        { text: "t", labels: [["emotion", "joy"]] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });

    expect(
      within(preview("多標籤")).getByText("第 2 列「labels」：混用扁平與階層標籤格式"),
    ).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("surprise").length).toBeGreaterThan(0);
    expect(within(preview("多標籤")).getByText("選擇標籤")).toBeInTheDocument();
    expect(next()).toBeDisabled();
  });

  it("[03-02-S159] blocks a path that matches no full path, naming row 4", () => {
    renderPrefilled({
      records: [
        { text: "t", labels: [["emotion", "joy"]] },
        { text: "t", labels: [["emotion"]] },
        { text: "t", labels: [["emotion", "joy"]] },
        { text: "t", labels: [["joy"]] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });

    expect(
      within(preview("多標籤")).getByText(
        "第 4 列「labels」：路徑沒有從根開始，對不上任何一條完整路徑",
      ),
    ).toBeInTheDocument();
    expect(next()).toBeDisabled();
  });

  it("路徑段是數字時擋下: the number is not taken as a string", () => {
    renderPrefilled({
      records: [
        { text: "t", labels: [["emotion", "joy"]] },
        { text: "t", labels: [["emotion", 1]] },
      ],
      roles: { text: "input", labels: "output" },
      keys: ["multi_label"],
    });

    expect(
      within(preview("多標籤")).getByText("第 2 列「labels」：路徑裡有不是字串的段"),
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue("1")).toBeNull();
    expect(next()).toBeDisabled();
  });

  it("單一標籤的值超過 500 種時擋下: the defaults stay and row 530 is named", () => {
    const value = (row: number) => {
      if (row <= 500) return `v${String(row)}`;
      return row === 530 ? "v501" : "v1";
    };
    renderPrefilled({
      records: Array.from({ length: 600 }, (_, i) => ({ text: "t", sentiment: value(i + 1) })),
      roles: { text: "input", sentiment: "output" },
      keys: ["single_label"],
    });

    expect(blocker()).toHaveTextContent("第 530 列「sentiment」：不重複的值超過 500 個");
    expect(screen.getByDisplayValue("positive")).toBeInTheDocument();
    const chips = within(within(preview("單一標籤")).getByRole("group")).getAllByRole("button");
    expect(chips.every((chip) => chip.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(next()).toBeDisabled();
  });

  it("[03-02-S133] (panel and preview) dimensions from the keys, sliders at 0.2 and 0.7", () => {
    renderPrefilled({
      records: [
        { text: "t", scores: { valence: 0.2, arousal: 0.7 } },
        { text: "t", scores: { valence: 0.9, arousal: 0.1 } },
      ],
      roles: { text: "input", scores: "output" },
      keys: ["multi_dimension"],
    });

    expect(screen.getAllByDisplayValue("valence").length).toBeGreaterThan(0);
    expect(screen.getAllByDisplayValue("arousal").length).toBeGreaterThan(0);
    expect(screen.getByRole("slider", { name: "valence" })).toHaveValue("0.2");
    expect(screen.getByRole("slider", { name: "arousal" })).toHaveValue("0.7");
  });

  it("starts the single dimension slider at the first record's value", () => {
    renderPrefilled({
      records: [
        { text: "t", score: 3 },
        { text: "t", score: 4 },
      ],
      roles: { text: "input", score: "output" },
      keys: ["single_dimension"],
    });

    expect(screen.getByRole("slider", { name: "score" })).toHaveValue("3");
  });

  it("沒有輸出欄位時用預設值: the default options and dimensions, nothing preselected", () => {
    renderPrefilled({
      records: [{ text: "t" }, { text: "u" }],
      roles: { text: "input" },
      keys: ["single_label", "multi_dimension"],
    });

    const chips = within(within(preview("單一標籤")).getByRole("group")).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual(["positive", "neutral", "negative"]);
    expect(chips.every((chip) => chip.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(screen.getByRole("slider", { name: "valence" })).toHaveValue("5");
    expect(screen.queryByText("正在從資料集帶入預設值…")).toBeNull();
  });
});

describe("free text from the prefill", () => {
  it("自由文字依順序呈現三塊: evidence, instruction, input, response instruction, then the prefilled answer", () => {
    renderPrefilled({
      records: [
        { context: "背景", text: "輸入", answer: "標準回答" },
        { context: "背景", text: "輸入", answer: "另一個" },
      ],
      roles: { context: "evidence", text: "input", answer: "output" },
      keys: ["free_text"],
    });

    const block = screen.getByRole("region", { name: "標記預覽" });
    const order = ["背景參考 (Evidence)", "請閱讀以下內容", "輸入", "請輸入回答"].map((text) =>
      within(block).getByText(text),
    );
    for (let i = 1; i < order.length; i += 1) {
      const before = order[i - 1];
      const after = order[i];
      if (before === undefined || after === undefined) throw new Error("missing block");
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId("generation-answer-input")).toHaveValue("標準回答");
  });

  it("[03-02-S121] without an output column the box is empty with no 回答, also after unticking 無法判定", async () => {
    const user = userEvent.setup();
    renderPrefilled({
      records: [{ text: "輸入" }, { text: "輸入" }],
      roles: { text: "input" },
      keys: ["free_text"],
    });
    const tick = screen.getByRole("button", { name: "無法判定 (Bypass)" });

    await user.click(tick);
    await user.click(tick);

    expect(screen.getByTestId("generation-answer-input")).toHaveValue("");
    expect(screen.queryByText("回答")).toBeNull();
    expect(screen.getByText("0 / 512")).toBeInTheDocument();
  });

  it("沒有指定輸出欄位時作答框不預填: empty, with the placeholder and 0 / 512", () => {
    renderPrefilled({
      records: [{ text: "輸入" }, { text: "輸入" }],
      roles: { text: "input" },
      keys: ["free_text"],
    });

    const box = screen.getByTestId("generation-answer-input");
    expect(box).toHaveValue("");
    expect(box).toHaveAttribute("placeholder", "在此輸入回答…");
    expect(screen.getByText("0 / 512")).toBeInTheDocument();
    expect(screen.queryByText("回答")).toBeNull();
  });
});
