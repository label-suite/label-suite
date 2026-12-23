/**
 * The config tool card under step two's columns (spec task-label-config
 * 「範本按鈕」「上傳設定檔」「設定內容與設定欄位共用同一份設定」「兩種格式來回不失真」
 * 「自由文字沒有顯示參考答案的設定」「讀進帶舊設定的設定會清掉它」「序列標註不接受允許重疊」
 * 「階層標籤的上限與三個入口共用的檢查」「項目對名稱」), on the real draft store.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { getTaskNewDraft, resetTaskNewDraft } from "../../task-new-draft-store";
import { renderConfigTools } from "./config-tools.test-helper";

type Tools = ReturnType<typeof renderConfigTools>;

afterEach(() => {
  resetTaskNewDraft();
});

const blocker = () => screen.queryByTestId("step-two-blocker");
const errorLine = () => screen.queryByTestId("config-error");
const format = (name: "YAML" | "JSON") => screen.getByRole("button", { name });

async function replaceText(tools: Tools, text: string) {
  await tools.user.clear(tools.editor());
  await tools.user.click(tools.editor());
  await tools.user.paste(text);
}

/** Switches a synced editor to JSON and pastes `document` into it. */
async function pasteJson(tools: Tools, document: unknown) {
  if (format("JSON").getAttribute("aria-pressed") !== "true")
    await tools.user.click(format("JSON"));
  await replaceText(tools, JSON.stringify(document, null, 2));
}

function fileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  return input;
}

/** Uploads without the input's `accept` filter, as a picker set to all files would. */
async function upload(file: File) {
  const user: UserEvent = userEvent.setup({ applyAccept: false });
  await user.upload(fileInput(), file);
}

function node(id: string, children: unknown[] = [], color: string | null = null) {
  return { id, name: id, color: children.length > 0 ? null : (color ?? "#10B981"), children };
}

function multiLabel(labelOptions: unknown, maxSelections: unknown = 0) {
  return {
    input_type: "single_item",
    outputs: [
      {
        type: "multi_label",
        config: { label_options: labelOptions, max_selections: maxSelections, allow_bypass: true },
      },
    ],
  };
}

describe("ConfigToolsCard", () => {
  it("[03-02-S183] offers one template per chosen type in tick order, then the upload", () => {
    renderConfigTools(["single_label", "sequence_tagging"]);
    const card = screen.getByTestId("step2-supporting-tools");

    expect(within(card).getByText("從範本開始或者上傳設定檔")).toBeInTheDocument();
    const buttons = within(card)
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(buttons.slice(0, 3)).toEqual([
      "套用預設範本：單一標籤",
      "套用預設範本：序列標註",
      "上傳設定檔（YAML / JSON）",
    ]);
    expect(within(card).getByText("Code")).toBeInTheDocument();
    expect(format("YAML")).toHaveAttribute("aria-pressed", "true");
    expect(format("JSON")).toHaveAttribute("aria-pressed", "false");
  });

  it("點範本只載入不套用", async () => {
    const tools = renderConfigTools(["single_label"]);
    const first = screen.getByRole("textbox", { name: "標籤選項 1" });
    await tools.user.clear(first);
    await tools.user.type(first, "正向");

    await tools.user.click(screen.getByRole("button", { name: "套用預設範本：單一標籤" }));

    expect(tools.editor().value).toContain("name: positive");
    expect(tools.save()).toBeEnabled();
    expect(tools.next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("請先儲存 Code 內容");
    expect(screen.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("正向");
    expect(within(tools.notices()).getByText("範本已載入，請按「儲存」套用")).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );

    await tools.user.click(tools.save());

    expect(screen.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("positive");
    expect(tools.next()).toBeEnabled();
  });

  it("有未儲存改動時範本直接取代草稿", async () => {
    const tools = renderConfigTools(["single_label", "sequence_tagging"]);
    await tools.user.type(tools.editor(), "# typed");

    await tools.user.click(screen.getByRole("button", { name: "套用預設範本：序列標註" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(tools.editor().value).toContain("name: PER");
    expect(tools.editor().value).not.toContain("# typed");
    expect(tools.save()).toBeEnabled();
  });

  it("[03-02-S78] loads an uploaded file unsaved, in its format", async () => {
    const tools = renderConfigTools(["single_label"]);
    const before = getTaskNewDraft().outputSettings;
    const text = JSON.stringify({
      input_type: "single_item",
      outputs: [
        { type: "single_label", config: { label_options: [{ name: "好", color: "#10B981" }] } },
      ],
    });

    await upload(new File([text], "config.json", { type: "application/json" }));

    await waitFor(() => {
      expect(tools.editor()).toHaveValue(text);
    });
    expect(format("JSON")).toHaveAttribute("aria-pressed", "true");
    expect(within(tools.notices()).getByText("設定檔已載入，請按「儲存」套用")).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );
    expect(getTaskNewDraft().outputSettings).toBe(before);
    expect(screen.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("positive");
    expect(tools.save()).toBeEnabled();
  });

  it("副檔名不對時不讀", async () => {
    const tools = renderConfigTools(["single_label"]);
    const before = tools.editor().value;

    await upload(new File(["input_type: x"], "config.txt", { type: "text/plain" }));

    const notice = await within(tools.notices()).findByText(
      "設定檔格式錯誤，請上傳 YAML / YML / JSON",
    );
    expect(notice).toHaveAttribute("data-variant", "error");
    expect(notice).toHaveAttribute("data-placement", "bottom-end");
    expect(tools.editor()).toHaveValue(before);
    expect(tools.save()).toBeDisabled();
  });

  it("超過 1 MB 時不讀", async () => {
    const tools = renderConfigTools(["single_label"]);
    const before = tools.editor().value;

    await upload(new File(["a".repeat(1_258_292)], "config.yaml"));

    const notice = await within(tools.notices()).findByText("設定檔超過 1 MB 上限");
    expect(notice).toHaveAttribute("data-variant", "error");
    expect(tools.editor()).toHaveValue(before);
  });

  it("[03-02-S73] follows a panel edit at once while synced", async () => {
    const tools = renderConfigTools(["single_label"]);
    const first = screen.getByRole("textbox", { name: "標籤選項 1" });

    await tools.user.clear(first);
    await tools.user.type(first, "正向");

    expect(tools.editor().value).toContain("name: 正向");
    expect(tools.editor().value).toMatch(/^input_type: single_item\noutputs:/);
    expect(tools.editor().value).toContain("- type: single_label");
  });

  it("[03-02-S74] applies a saved edit to the panel and syncs", async () => {
    const tools = renderConfigTools(["single_label"]);

    await replaceText(tools, tools.editor().value.replace("name: negative", "name: 負向"));
    expect(tools.save()).toBeEnabled();
    expect(tools.next()).toBeDisabled();
    await tools.user.click(tools.save());

    expect(screen.getByRole("textbox", { name: "標籤選項 3" })).toHaveValue("負向");
    const synced = within(tools.notices()).getByText("Code 設定已同步");
    expect(synced).toHaveAttribute("data-variant", "success");
    expect(synced).toHaveAttribute("data-placement", "bottom-end");
    expect(tools.save()).toBeDisabled();
    expect(errorLine()).toBeNull();
    expect(tools.next()).toBeEnabled();
  });

  it("[03-02-S75] points at the line, then the field, keeping the text", async () => {
    const tools = renderConfigTools(["multi_label"]);
    const lines = tools.editor().value.split("\n");
    lines[2] = (lines[2] ?? "").replace("multi_label", '"multi_label');
    const broken = lines.join("\n");

    await replaceText(tools, broken);
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^第 3 行第/);
    expect(errorLine()).toHaveAttribute("role", "alert");
    expect(tools.editor()).toHaveValue(broken);
    expect(tools.next()).toBeDisabled();

    const wrong = tools
      .editor()
      .value.replace('"multi_label', "multi_label")
      .replace("max_selections: 0", 'max_selections: "two"');
    await replaceText(tools, wrong);
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^多標籤 › 最多可選數量（0 = 不限）：/);
    expect(tools.editor()).toHaveValue(wrong);
    expect(getTaskNewDraft().outputSettings.multi_label?.max_selections).toBe(0);
    expect(tools.next()).toBeDisabled();
  });

  it("貼上的設定內容含間距過大時顯示同一句", async () => {
    const tools = renderConfigTools(["single_dimension"]);
    const before = getTaskNewDraft().outputSettings;

    await pasteJson(tools, {
      input_type: "single_item",
      outputs: [
        {
          type: "single_dimension",
          config: { dimension_name: "流暢度", min: 1, max: 6, step: 7, allow_bypass: true },
        },
      ],
    });
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent("「流暢度」的間距不能大於最大值與最小值的差（5）");
    expect(getTaskNewDraft().outputSettings).toBe(before);
    expect(tools.next()).toBeDisabled();
  });

  it("間距的錯誤還在時把最大值打成無限大，頁面照常顯示", async () => {
    const tools = renderConfigTools(["single_dimension"]);
    const text = (max: string) =>
      [
        "{",
        '  "input_type": "single_item",',
        '  "outputs": [{ "type": "single_dimension", "config": {',
        `    "dimension_name": "流暢度", "min": 1, "max": ${max}, "step": 7, "allow_bypass": true`,
        "  } }]",
        "}",
      ].join("\n");
    await tools.user.click(format("JSON"));
    await replaceText(tools, text("6"));
    await tools.user.click(tools.save());
    expect(errorLine()).toHaveTextContent("「流暢度」的間距不能大於最大值與最小值的差（5）");

    await replaceText(tools, text("1e999"));

    expect(tools.editor()).toHaveValue(text("1e999"));
    expect(errorLine()).not.toBeNull();
    expect(tools.next()).toBeDisabled();
  });

  it("設定內容不能改第一步的選擇", async () => {
    const tools = renderConfigTools(["single_label"]);
    const original = tools.editor().value;

    await replaceText(tools, original.replace("input_type: single_item", "input_type: item_pair"));
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent("input_type：輸入類型與輸出類型要和第一步一致");
    expect(getTaskNewDraft().inputTypeKey).toBe("single_item");

    await replaceText(
      tools,
      `${original}  - type: multi_label\n    config:\n      label_options: []\n`,
    );
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent("outputs：輸入類型與輸出類型要和第一步一致");
    expect(getTaskNewDraft().outputTypeKeys).toEqual(["single_label"]);
  });

  it("[03-02-S170] keeps the format while unsaved, saying why", async () => {
    const tools = renderConfigTools(["single_label"]);
    await tools.user.type(tools.editor(), "# typed");
    const typed = tools.editor().value;

    await tools.user.click(format("JSON"));

    expect(format("YAML")).toHaveAttribute("aria-pressed", "true");
    expect(tools.editor()).toHaveValue(typed);
    for (const button of [format("YAML"), format("JSON")]) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription("請先儲存 Code 內容");
    }
  });

  it("switches the format while synced", async () => {
    const tools = renderConfigTools(["single_label"]);

    await tools.user.click(format("JSON"));

    expect(format("JSON")).toHaveAttribute("aria-pressed", "true");
    expect(format("JSON")).not.toHaveAttribute("aria-disabled");
    expect(JSON.parse(tools.editor().value)).toMatchObject({ input_type: "single_item" });
  });

  it("有未儲存改動時設定欄位不覆寫內容", async () => {
    const tools = renderConfigTools(["single_label"]);
    await tools.user.type(tools.editor(), "# typed");
    const typed = tools.editor().value;
    const first = screen.getByRole("textbox", { name: "標籤選項 1" });

    await tools.user.clear(first);
    await tools.user.type(first, "正向");

    expect(tools.editor()).toHaveValue(typed);
  });

  it("[03-02-S171] keeps the tree through YAML and JSON saves", async () => {
    const tools = renderConfigTools(["multi_label"]);
    const tree = [
      node("emotion", [node("001", [node("yes", [], "#EC4899")]), node("calm", [], "#0EA5E9")]),
      node("other", [], "#F59E0B"),
    ];
    await pasteJson(tools, multiLabel(tree, 2));
    await tools.user.click(tools.save());
    const saved = getTaskNewDraft().outputSettings.multi_label;
    expect(saved).toEqual({ label_options: tree, max_selections: 2, allow_bypass: true });

    await tools.user.click(format("YAML"));
    await replaceText(tools, tools.editor().value);
    await tools.user.click(tools.save());
    expect(getTaskNewDraft().outputSettings.multi_label).toEqual(saved);
    expect(tools.editor().value).toContain('id: "001"');

    await tools.user.click(format("JSON"));
    await replaceText(tools, tools.editor().value);
    await tools.user.click(tools.save());
    expect(getTaskNewDraft().outputSettings.multi_label).toEqual(saved);
    expect(screen.getByRole("textbox", { name: "節點 ID 001" })).toHaveValue("001");
    expect(screen.getByRole("textbox", { name: "節點 ID yes" })).toHaveValue("yes");
  });

  it("[03-02-S150] refuses allow_overlapping and names it", async () => {
    const tools = renderConfigTools(["sequence_tagging"]);
    const pasted = tools
      .editor()
      .value.replace(
        "snap_unit: character",
        "snap_unit: character\n      allow_overlapping: false",
      );

    await replaceText(tools, pasted);
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^序列標註 › allow_overlapping：/);
    expect(tools.editor()).toHaveValue(pasted);
    expect(screen.queryByText("允許重疊標記")).toBeNull();
    expect(tools.next()).toBeDisabled();
  });

  it("[03-02-S152] shows no reference-answer setting for free text", () => {
    const tools = renderConfigTools(["free_text"]);
    const text = tools.editor().value;

    expect(text).not.toMatch(/show_reference/);
    const config = text.slice(text.indexOf("config:"));
    const keys = [...config.matchAll(/^ {6}(\w+):/gm)].map((match) => match[1]);
    expect(keys).toEqual(["input_instruction", "output_instruction", "max_length", "allow_bypass"]);
  });

  it("在設定內容區移除舊參考答案鍵", async () => {
    const tools = renderConfigTools(["free_text"]);

    await replaceText(
      tools,
      tools
        .editor()
        .value.replace(
          "max_length: 512",
          "max_length: 512\n      show_reference_to_annotator: true",
        ),
    );
    await tools.user.click(tools.save());

    expect(errorLine()).toBeNull();
    expect(tools.editor().value).not.toContain("show_reference");
    expect(tools.next()).toBeEnabled();
  });

  it("[03-02-S153] cleans an uploaded legacy free-text config on save", async () => {
    const tools = renderConfigTools(["free_text"]);
    const text = JSON.stringify({
      input_type: "single_item",
      outputs: [
        {
          type: "free_text",
          config: { show_reference_to_annotator: true, max_length: 300, allow_bypass: true },
        },
      ],
    });
    await upload(new File([text], "legacy.json"));
    await waitFor(() => {
      expect(tools.editor()).toHaveValue(text);
    });

    await tools.user.click(tools.save());

    expect(screen.getByRole("textbox", { name: "輸入區說明" })).toHaveValue("請閱讀以下內容");
    expect(screen.getByRole("textbox", { name: "作答區說明" })).toHaveValue("請輸入回答");
    expect(screen.getByRole("spinbutton", { name: "最大字數" })).toHaveValue(300);
    expect(tools.editor().value).not.toContain("show_reference");
    expect(tools.next()).toBeEnabled();
  });

  it("[03-02-S161] does not apply item names that are not two texts", async () => {
    const tools = renderConfigTools(["single_label"], { inputType: "item_pair" });
    const names = getTaskNewDraft().itemNames;
    const text = tools.editor().value;
    const start = text.indexOf("item_names:");
    const end = text.indexOf("outputs:");

    await replaceText(tools, `${text.slice(0, start)}item_names:\n  - 前提\n${text.slice(end)}`);
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^item_names：/);
    expect(getTaskNewDraft().itemNames).toEqual(names);
  });

  it("項目對名稱超過 100 字時不套用", async () => {
    const tools = renderConfigTools(["single_label"], { inputType: "item_pair" });
    const names = getTaskNewDraft().itemNames;
    const text = tools.editor().value;
    const start = text.indexOf("item_names:");
    const end = text.indexOf("outputs:");

    await replaceText(
      tools,
      `${text.slice(0, start)}item_names:\n  - ${"長".repeat(101)}\n  - 假設\n${text.slice(end)}`,
    );
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^item_names › 1：/);
    expect(getTaskNewDraft().itemNames).toEqual(names);
  });

  it("[03-02-S112] refuses a pasted tree over 500 nodes, keeping the last valid one", async () => {
    const tools = renderConfigTools(["multi_label"]);
    const before = getTaskNewDraft().outputSettings.multi_label;
    const tree = Array.from({ length: 501 }, (_, i) => node(`n${String(i)}`));

    await pasteJson(tools, multiLabel(tree));
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^多標籤 › 標籤選項：標籤樹不可超過 500 個節點。/);
    expect(getTaskNewDraft().outputSettings.multi_label).toBe(before);
  });

  it("[03-02-S160] refuses an empty tree, then a coloured branch, by node id", async () => {
    const tools = renderConfigTools(["multi_label"]);
    const before = getTaskNewDraft().outputSettings.multi_label;

    await pasteJson(tools, multiLabel([]));
    await tools.user.click(tools.save());
    expect(errorLine()).toHaveTextContent(/^多標籤 › 標籤選項：/);

    const branch = { id: "emotion", name: "Emotion", color: "#10B981", children: [node("joy")] };
    await replaceText(tools, JSON.stringify(multiLabel([branch])));
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(
      "多標籤 › 標籤選項 › emotion › color：只有葉節點可以設定顏色。",
    );
    expect(getTaskNewDraft().outputSettings.multi_label).toBe(before);
  });

  it("子節點不是清單時擋下", async () => {
    const tools = renderConfigTools(["multi_label"]);
    const joy = { id: "joy", name: "Joy", color: "#10B981", children: "joy" };

    await pasteJson(tools, multiLabel([node("emotion", [joy])]));
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(
      "多標籤 › 標籤選項 › emotion › joy › children：子節點必須是節點清單。",
    );
  });

  it("第 9 層不能新增 (設定內容)", async () => {
    const tools = renderConfigTools(["multi_label"]);
    let chain = node("level9");
    for (let level = 8; level >= 1; level -= 1) chain = node(`level${String(level)}`, [chain]);

    await pasteJson(tools, multiLabel([chain]));
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/› level8 › level9：標籤樹深度不可超過 8 層。$/);
  });
});

describe("a settings text that turns off a switch that stays on", () => {
  const noteOf = (tools: Tools) => tools.notices().querySelectorAll("p");
  /** Replaces every `allow_bypass` in the synced JSON text. */
  async function writeBypass(tools: Tools, value: string) {
    await tools.user.click(format("JSON"));
    const text = tools.editor().value;
    await replaceText(tools, text.replaceAll('"allow_bypass": true', `"allow_bypass": ${value}`));
    await tools.user.click(tools.save());
  }

  it("好幾種一起被關掉時依選擇的順序列出, once", async () => {
    const tools = renderConfigTools([
      "relation_identification",
      "sequence_tagging",
      "single_label",
      "entity_recognition",
    ]);

    await writeBypass(tools, "false");

    expect([...noteOf(tools)].map((note) => note.textContent)).toEqual([
      "「關係識別、序列標註、實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。",
    ]);
    const notice = within(tools.notices()).getByText("Code 設定已同步");
    expect(notice).toHaveAttribute("data-variant", "warning");
    expect(notice).toHaveAttribute("data-placement", "bottom-end");
    expect(getTaskNewDraft().outputSettings.single_label?.allow_bypass).toBe(false);
    expect(getTaskNewDraft().outputSettings.sequence_tagging?.allow_bypass).toBe(true);
    expect(tools.next()).toBeEnabled();
  });

  it("沒有寫那個開關時不提示: only the notice it always had", async () => {
    const tools = renderConfigTools(["entity_recognition"]);
    await tools.user.click(format("JSON"));
    const text = tools.editor().value;

    await replaceText(tools, text.replace(/,\s*"allow_bypass": true/, ""));
    await tools.user.click(tools.save());

    expect(errorLine()).toBeNull();
    expect(getTaskNewDraft().outputSettings.entity_recognition?.allow_bypass).toBe(true);
    expect(within(tools.notices()).getByText("Code 設定已同步")).toHaveAttribute(
      "data-variant",
      "success",
    );
    expect(noteOf(tools)).toHaveLength(0);
  });

  it.each(["null", '"no"'])("寫的不是是或否時照樣算錯誤: %s", async (value) => {
    const tools = renderConfigTools(["entity_recognition"]);
    const before = getTaskNewDraft().outputSettings;

    await writeBypass(tools, value);

    expect(errorLine()).toHaveTextContent(/^實體辨識 › 允許無法判定 \(Bypass\)：/);
    expect(tools.editor().value).toContain(`"allow_bypass": ${value}`);
    expect(getTaskNewDraft().outputSettings).toBe(before);
    expect(within(tools.notices()).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("設定內容有其他錯誤時不提示", async () => {
    const tools = renderConfigTools(["single_label", "entity_recognition"]);
    const document = {
      input_type: "single_item",
      outputs: [
        { type: "single_label", config: { label_options: [], allow_bypass: true } },
        { type: "entity_recognition", config: { allow_bypass: false } },
      ],
    };

    await pasteJson(tools, document);
    await tools.user.click(tools.save());

    expect(errorLine()).toHaveTextContent(/^單一標籤 › 標籤選項：/);
    expect(within(tools.notices()).queryAllByRole("listitem")).toHaveLength(0);
  });
});
