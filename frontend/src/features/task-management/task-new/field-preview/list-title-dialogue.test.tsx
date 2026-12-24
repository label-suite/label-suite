/**
 * The list title select and preview, and the dialogue section (ui-design
 * §欄位預覽區; spec task-creation 「清單標題」「對話串欄位」; Q1: the preview and
 * the dialogue section sit below the table, the list title select in the
 * record source row).
 */
import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { setInputTypeKey } from "../task-new-draft-store";
import { jsonFile, renderStepOne, sample } from "./render-step-one.test-helper";

function roleSelect(column: string): HTMLElement {
  return screen.getByRole("combobox", { name: `角色：${column}` });
}

function titleSelect(): HTMLElement {
  return screen.getByTestId("list-title-field-select");
}

function titleOptions(): string[] {
  return within(titleSelect())
    .getAllByRole("option")
    .map((option) => option.textContent);
}

function previewLines(): string[] {
  return screen.getAllByTestId("list-title-preview-item").map((item) => item.textContent);
}

/** Records with input `text`, evidence `context`, output `gold_label`, and `id`, `meta`. */
const MIXED = [1, 2, 3, 4].map((id) => ({
  id,
  text: `文字 ${String(id)}`,
  context: `背景 ${String(id)}`,
  gold_label: "pos",
  meta: "m",
}));

describe("list title", () => {
  it("[03-02-S38] offers only auto, Input, Evidence and a non-Output id", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));
    await user.selectOptions(roleSelect("context"), "evidence");
    await user.selectOptions(roleSelect("gold_label"), "output");

    expect(titleOptions()).toEqual(["自動（依資料形狀）", "id", "text", "context"]);
  });

  it("[03-02-S22] never offers or previews the answer-like columns left not used", async () => {
    const { upload } = renderStepOne();

    await upload(sample("cues"));

    expect(titleOptions()).toEqual(["自動（依資料形狀）", "text"]);
    expect(previewLines().join(" ")).not.toMatch(/pos|yes|start/);
  });

  it("places the select in the record source row and the preview below the table", async () => {
    const { upload } = renderStepOne();
    await upload(sample("array"));

    const table = screen.getByRole("table");
    const select = titleSelect();
    const preview = screen.getByTestId("list-title-preview");
    expect(select.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(table.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[03-02-S39] lists the chosen column's first three values at once", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));

    await user.selectOptions(titleSelect(), "text");

    expect(previewLines()).toEqual(["文字 1", "文字 2", "文字 3"]);
  });

  it("auto titles by the first Input's text", async () => {
    const { upload } = renderStepOne();

    await upload(jsonFile("m.json", MIXED));

    expect(previewLines()).toEqual(["文字 1", "文字 2", "文字 3"]);
  });

  it("[03-02-S40][03-02-S42] falls back to auto with a notice that stays until chosen again", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));
    await user.selectOptions(titleSelect(), "text");

    await user.selectOptions(roleSelect("text"), "unused");

    expect(titleSelect()).toHaveValue("");
    const notice = "原本選定的欄位已不可用，清單標題已改回自動。";
    expect(screen.getByTestId("list-title-revert-notice")).toHaveTextContent(notice);
    expect(previewLines()).toEqual(["1", "2", "3"]);
    await user.selectOptions(roleSelect("meta"), "evidence");
    expect(screen.getByTestId("list-title-revert-notice")).toBeInTheDocument();
    await user.selectOptions(titleSelect(), "meta");
    expect(screen.queryByTestId("list-title-revert-notice")).toBeNull();
  });

  it("[03-02-S42] drops the notice once every file is removed", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));
    await user.selectOptions(titleSelect(), "text");
    await user.selectOptions(roleSelect("text"), "unused");

    await user.click(screen.getByRole("button", { name: "移除檔案" }));

    expect(screen.queryByTestId("list-title-revert-notice")).toBeNull();
  });

  it("[03-02-S41] falls back to auto when the chosen id becomes Output", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));
    await user.selectOptions(titleSelect(), "id");

    await user.selectOptions(roleSelect("id"), "output");

    expect(titleSelect()).toHaveValue("");
    expect(screen.getByTestId("list-title-revert-notice")).toBeInTheDocument();
  });

  it("[03-02-S43] keeps id when it becomes not used", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", MIXED));
    await user.selectOptions(roleSelect("id"), "input");
    await user.selectOptions(titleSelect(), "id");

    await user.selectOptions(roleSelect("id"), "unused");

    expect(titleSelect()).toHaveValue("id");
    expect(screen.queryByTestId("list-title-revert-notice")).toBeNull();
  });

  it("選定欄位的標題截斷與空白", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("longTitle"));

    await user.selectOptions(titleSelect(), "text");

    expect(previewLines()).toEqual([`${"標題".repeat(20)}…`, "（空白）"]);
  });
});

describe("list title of a dialogue", () => {
  const TALK = [
    {
      talk: [
        { who: "王小明", say: "你好" },
        { who: "店員", say: "歡迎" },
      ],
    },
    {
      talk: [
        { who: "", say: "在嗎" },
        { who: "店員", say: "在" },
      ],
    },
  ];

  afterEach(async () => {
    await changeInterfaceLanguage("zh-TW");
  });

  it("[03-02-S271] 自動標題有發言者前綴: with the colon of the interface language, auto or chosen", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("t.json", TALK));
    await user.selectOptions(roleSelect("talk"), "input");
    const block = screen.getByTestId("dialogue-fields-block");
    await user.selectOptions(within(block).getByRole("combobox", { name: "文字欄位" }), "say");
    await user.selectOptions(within(block).getByRole("combobox", { name: "發言者欄位" }), "who");
    expect(previewLines()).toEqual(["王小明：你好", "在嗎"]);

    await user.selectOptions(titleSelect(), "talk");
    expect(previewLines()).toEqual(["王小明：你好", "在嗎"]);
    await user.selectOptions(titleSelect(), "");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    expect(previewLines()).toEqual(["王小明: 你好", "在嗎"]);
  });
});

describe("dialogue", () => {
  it("[03-02-S44] proposes turns below the table, ticked, with text, speaker and turn id", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");

    const block = screen.getByTestId("dialogue-fields-block");
    expect(block).toHaveTextContent("對話串欄位 (turns)");
    expect(within(block).getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeChecked();
    expect(within(block).getByRole("combobox", { name: "文字欄位" })).toHaveValue("text");
    expect(within(block).getByRole("combobox", { name: "發言者欄位" })).toHaveValue("speaker");
    expect(within(block).getByRole("combobox", { name: "發言編號欄位" })).toHaveValue("turn_id");
    const table = screen.getByRole("table");
    expect(table.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[03-02-S45] proposes nothing for a string Input", async () => {
    const { upload } = renderStepOne();

    await upload(sample("twoRecords"));

    expect(screen.queryByTestId("dialogue-fields-block")).toBeNull();
  });

  it("[03-02-S46] leaves reply-to on 不使用 though reply_to qualifies", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");

    const reply = screen.getByRole("combobox", { name: "回覆對象欄位" });
    expect(reply).toHaveValue("");
    expect(within(reply).getByRole("option", { name: "reply_to" })).toBeInTheDocument();
    expect(within(reply).getByRole("option", { name: "回覆對象：不使用" })).toBeInTheDocument();
  });

  it("回覆對象留空就是根發言: a null reply_to keeps the mapping and blocks nothing", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");

    await user.selectOptions(screen.getByRole("combobox", { name: "回覆對象欄位" }), "reply_to");

    expect(screen.getByRole("combobox", { name: "回覆對象欄位" })).toHaveValue("reply_to");
    const header = roleSelect("turns").closest("th");
    expect(header?.textContent).toContain("全部 3 筆有值");
  });

  it("[03-02-S48] draws no reply-to select without a candidate, and the other three", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogueNoReply"));
    await user.selectOptions(roleSelect("turns"), "input");

    const block = screen.getByTestId("dialogue-fields-block");
    expect(within(block).queryByRole("combobox", { name: "回覆對象欄位" })).toBeNull();
    expect(within(block).getAllByRole("combobox")).toHaveLength(3);
  });

  it("[03-02-S49] stays unticked and unfilled after the files are uploaded again", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");
    await user.click(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" }));
    const block = screen.getByTestId("dialogue-fields-block");
    expect(within(block).getByRole("combobox", { name: "文字欄位" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "移除檔案" }));
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");

    const again = screen.getByTestId("dialogue-fields-block");
    expect(within(again).getByRole("checkbox")).not.toBeChecked();
    for (const select of within(again).getAllByRole("combobox")) {
      expect(select).toBeDisabled();
      expect(select).toHaveValue("");
    }
  });

  it("[03-02-S50] clears only reply-to when it stops being valid", async () => {
    const { user, upload, settle } = renderStepOne();
    const turns = (reply: boolean) => [
      { text: "a", speaker: "A", turn_id: 1, ...(reply ? { reply_to: "0" } : {}) },
      { text: "b", speaker: "B", turn_id: 2 },
    ];
    await upload(
      jsonFile("d.json", {
        one: [1, 2].map((id) => ({ id, turns: turns(true) })),
        two: [1, 2].map((id) => ({ id, turns: turns(false) })),
      }),
    );
    await user.selectOptions(roleSelect("turns"), "input");
    await user.selectOptions(screen.getByRole("combobox", { name: "回覆對象欄位" }), "reply_to");

    await user.selectOptions(screen.getByRole("combobox", { name: "資料列來源" }), "two · 2 筆");
    await settle();
    await user.selectOptions(roleSelect("turns"), "input");

    const reply = screen.getByRole("combobox", { name: "回覆對象欄位" });
    expect(reply).toHaveValue("");
    expect(within(reply).queryByRole("option", { name: "reply_to" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("text");
    expect(screen.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("speaker");
    expect(screen.getByRole("combobox", { name: "發言編號欄位" })).toHaveValue("turn_id");
  });

  it("項目對不提議對話串", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("dialogue"));
    await user.selectOptions(roleSelect("turns"), "input");

    act(() => {
      setInputTypeKey("item_pair");
    });

    expect(screen.queryByTestId("dialogue-fields-block")).toBeNull();
  });
});
