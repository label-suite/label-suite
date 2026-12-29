/**
 * The fields of each output type's panel come from its declaration (spec
 * task-label-config 「面板的設定欄位依輸出類型的宣告產生」).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { OPTIONS_ZH } from "../../task-new-fixtures.test-helper";
import { renderSettings } from "../label-config.test-helper";

function panel(name: RegExp): HTMLElement {
  return screen.getByRole("region", { name });
}

describe("ConfigField", () => {
  it("[03-02-S72] builds the sequence tagging panel from its declaration, in order, Bypass last", () => {
    renderSettings({ keys: ["sequence_tagging"] });
    const region = panel(/序列標註/);

    const names = within(region)
      .getAllByRole("textbox")
      .map((box) => box.getAttribute("aria-label"));
    expect(names).toEqual(["標籤類型 1", "標籤類型 2", "標籤類型 3"]);
    expect(
      within(region)
        .getAllByRole("textbox")
        .map((box) => (box as HTMLInputElement).value),
    ).toEqual(["PER", "ORG", "LOC"]);
    expect(within(region).getByRole("combobox", { name: /選取吸附/ })).toHaveValue("character");
    expect(within(region).getByRole("button", { name: /新增標籤類型/ })).toBeInTheDocument();
    const switches = within(region).getAllByRole("switch");
    expect(switches).toHaveLength(1);
    expect(switches[0]).toHaveAccessibleName("允許無法判定 (Bypass)");
  });

  it("[03-02-S151] has no 允許重疊標記 for sequence tagging", () => {
    renderSettings({ keys: ["sequence_tagging"] });

    expect(screen.queryByText("允許重疊標記")).toBeNull();
  });

  it("實體辨識的欄位與預設值: entity types, snapping, overlap off and Bypass on", () => {
    renderSettings({ keys: ["entity_recognition"] });
    const region = panel(/實體辨識/);

    expect(
      within(region)
        .getAllByRole("textbox")
        .map((box) => (box as HTMLInputElement).value),
    ).toEqual(["target", "aspect", "opinion"]);
    expect(within(region).getByRole("button", { name: /新增實體類型/ })).toBeInTheDocument();
    expect(within(region).getByRole("switch", { name: "允許重疊標記" })).not.toBeChecked();
    expect(
      within(region).getByRole("switch", { name: "允許重疊標記" }),
    ).toHaveAccessibleDescription("已停用");
    expect(within(region).getByRole("switch", { name: "允許無法判定 (Bypass)" })).toBeChecked();
    expect(
      within(region).getByRole("switch", { name: "允許無法判定 (Bypass)" }),
    ).toHaveAccessibleDescription(/^已啟用 這種輸出類型一律允許無法判定：/);
  });

  it("清單新增鈕依語境改字: each list's add button says what it adds", () => {
    renderSettings({ keys: ["sequence_tagging", "entity_recognition", "single_label"] });

    expect(screen.getByRole("button", { name: /新增標籤類型/ })).toBeInTheDocument();
  });

  it.each([
    ["entity_recognition", "新增實體類型"],
    ["single_label", "新增標籤"],
    ["multi_label", "新增根標籤"],
  ])("%s's add button reads %s", (key, label) => {
    renderSettings({ keys: [key] });

    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
  });

  it("多標籤的標籤選項是一棵樹: a tree, then the max-selection number, default 0", () => {
    renderSettings({ keys: ["multi_label"] });
    const region = panel(/多標籤/);

    expect(within(region).getByRole("tree", { name: "標籤分類樹" })).toBeInTheDocument();
    expect(
      within(region).getByRole("spinbutton", { name: "最多可選數量（0 = 不限）" }),
    ).toHaveValue(0);
  });

  it.each([
    ["zh-TW", "說明：標籤選項", "所有層級皆可選 — 父、子標籤可分別勾選，系統會保留其分類位置。"],
    [
      "en",
      "Help: 標籤選項",
      "Every level is selectable — parent and child labels are checked independently, and their category position is retained.",
    ],
  ] as const)(
    "標籤選項的說明 (%s): a 「?」 says that every level can be chosen",
    async (language, name, words) => {
      await changeInterfaceLanguage(language);
      renderSettings({ keys: ["multi_label"] });

      await userEvent.setup().hover(screen.getByRole("button", { name }));

      expect(await screen.findByRole("tooltip")).toHaveTextContent(words);
    },
  );

  it("標籤選項的說明: the platform's own hint comes first", async () => {
    const options = {
      ...OPTIONS_ZH,
      categories: OPTIONS_ZH.categories.map((category) => ({
        ...category,
        outputTypes: category.outputTypes.map((type) => ({
          ...type,
          settings: {
            ...type.settings,
            fields: type.settings.fields.map((field) =>
              field.kind === "label_tree" ? { ...field, hint: "平台的說明" } : field,
            ),
          },
        })),
      })),
    };
    renderSettings({ keys: ["multi_label"], options });

    await userEvent.setup().hover(screen.getByRole("button", { name: "說明：標籤選項" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent("平台的說明");
  });

  it("說明欄清空後的提示: an emptied instruction names itself, and is still required", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["free_text"] });

    for (const name of ["輸入區說明", "作答區說明"]) {
      const box = screen.getByRole("textbox", { name });
      await user.clear(box);
      expect(box).toHaveAttribute("placeholder", name);
      expect(box).toBeRequired();
    }
  });

  it.each([
    "sequence_tagging",
    "entity_recognition",
    "relation_identification",
    "single_label",
    "multi_label",
    "single_dimension",
    "multi_dimension",
    "free_text",
  ])("每一種都有無法判定開關: %s ends with the Bypass switch, on", (key) => {
    renderSettings({ keys: [key] });

    const switches = screen.getAllByRole("switch");
    expect(switches.at(-1)).toHaveAccessibleName("允許無法判定 (Bypass)");
    expect(switches.at(-1)).toBeChecked();
  });

  it("[03-02-S118] gives a single dimension one card with no add or remove", () => {
    renderSettings({ keys: ["single_dimension"] });

    expect(screen.getAllByTestId("regression-dimension-settings-card")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "維度名稱" })).toHaveValue("score");
    expect(screen.getByRole("spinbutton", { name: "最小值" })).toHaveValue(1);
    expect(screen.getByRole("spinbutton", { name: "最大值" })).toHaveValue(5);
    expect(screen.getByRole("spinbutton", { name: "間距" })).toHaveValue(1);
    expect(screen.queryByRole("button", { name: "移除維度" })).toBeNull();
    expect(screen.queryByRole("button", { name: /新增維度/ })).toBeNull();
  });

  it.each([
    ["zh-TW", ["維度名稱", "最小值", "最大值", "間距"]],
    ["en", ["Dimension name", "Min value", "Max value", "Step"]],
  ] as const)(
    "評分的欄位標出必填 (%s): a red star that a screen reader does not say",
    async (language, names) => {
      await changeInterfaceLanguage(language);
      renderSettings({ keys: ["single_dimension", "multi_dimension"] });

      for (const card of screen.getAllByTestId("regression-dimension-settings-card")) {
        for (const name of names) {
          const label = within(card).getByText(name, { exact: true, selector: "label" });
          const star = within(label).getByText("*");
          expect(star).toHaveAttribute("aria-hidden", "true");
          expect(star).toHaveClass("text-error");
          expect(within(card).getByLabelText(name, { exact: false })).toBeRequired();
          expect(
            within(card).getByRole(name === names[0] ? "textbox" : "spinbutton", { name }),
          ).toBeInTheDocument();
        }
      }
    },
  );

  it("[03-02-S119] gives a multi dimension removable cards and an add button, without a heading", () => {
    renderSettings({ keys: ["multi_dimension"] });

    expect(screen.getAllByTestId("regression-dimension-settings-card")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "移除維度" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: /新增維度/ })).toBeInTheDocument();
    expect(screen.queryByText("維度設定")).toBeNull();
  });

  it("[03-02-S152] (panel half) gives free text two instructions, a max length and Bypass, nothing about reference answers", () => {
    renderSettings({ keys: ["free_text"] });
    const region = panel(/自由文字/);

    expect(within(region).getByRole("textbox", { name: "輸入區說明" })).toHaveValue(
      "請閱讀以下內容",
    );
    expect(within(region).getByRole("textbox", { name: "作答區說明" })).toHaveValue("請輸入回答");
    expect(within(region).getByRole("spinbutton", { name: "最大字數" })).toHaveValue(512);
    expect(within(region).getByRole("button", { name: "說明：輸入區說明" })).toBeInTheDocument();
    expect(within(region).getAllByRole("switch")).toHaveLength(1);
    expect(within(region).queryByText(/參考答案/)).toBeNull();
  });

  /** The shipped options with 「允許無法判定」 kept on for exactly `fixed`. */
  function optionsKeepingOn(fixed: string[]): TaskCreationOptionsData {
    return {
      ...OPTIONS_ZH,
      categories: OPTIONS_ZH.categories.map((category) => ({
        ...category,
        outputTypes: category.outputTypes.map((type) => ({
          ...type,
          settings: {
            ...type.settings,
            fields: type.settings.fields.map((field) =>
              field.kind === "boolean" ? { ...field, alwaysOn: fixed.includes(type.key) } : field,
            ),
          },
        })),
      })),
    };
  }

  it("固定與否只看平台的宣告: the declaration decides, not the output type", async () => {
    const user = userEvent.setup();
    renderSettings({
      keys: ["single_label", "sequence_tagging"],
      options: optionsKeepingOn(["single_label"]),
    });
    const single = within(panel(/單一標籤/)).getByRole("switch");
    const sequence = within(panel(/序列標註/)).getByRole("switch");

    await user.click(single);
    await user.click(sequence);

    expect(single).toBeChecked();
    expect(within(panel(/單一標籤/)).getByText(/一律允許無法判定/)).toBeInTheDocument();
    expect(sequence).not.toBeChecked();
    expect(within(panel(/序列標註/)).queryByText(/一律允許無法判定/)).toBeNull();
  });

  it("reaches a switch that stays on with Tab, and keeps its reason out of its name", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["relation_identification"] });
    const toggle = screen.getByRole("switch");

    await user.click(screen.getByRole("textbox", { name: "語意類型標籤" }));
    await user.tab();

    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAccessibleName("允許無法判定 (Bypass)");
    expect(screen.getByText(/一律允許無法判定/).closest("label")).toBeNull();
  });
});
