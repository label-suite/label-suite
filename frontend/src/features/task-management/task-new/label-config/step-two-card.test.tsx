/**
 * Step two's card, its checks and the blocker (spec task-label-config
 * 「第二步的設定檢查」「阻擋訊息即時出現且只列第一個」「第二步分成標記設定與標記預覽兩塊」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { OPTIONS_EN, OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { StepTwoHost, type StepTwoHostProps } from "./step-two-card-host.test-helper";

function renderCard(props: StepTwoHostProps) {
  render(<StepTwoHost {...props} />);
  return { user: userEvent.setup(), next: () => screen.getByRole("button", { name: "下一步" }) };
}

const blocker = () => screen.queryByTestId("step-two-blocker");
const fieldErrors = () =>
  screen.queryAllByTestId("settings-field-error").map((error) => error.textContent);

/** Replaces the number in the box called `name`. */
async function setNumber(user: UserEvent, name: string, value: string, card = document.body) {
  const box = within(card).getByRole("spinbutton", { name });
  await user.clear(box);
  await user.type(box, value);
  return box;
}

describe("StepTwoCard", () => {
  it("用預設值進來沒有紅字: no message, no invalid field, Next enabled", () => {
    const { next } = renderCard({ keys: ["sequence_tagging", "single_label", "free_text"] });

    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeInTheDocument();
    expect(blocker()).toBeNull();
    expect(document.querySelector("[aria-invalid]")).toBeNull();
    expect(fieldErrors()).toEqual([]);
    expect(next()).toBeEnabled();
  });

  it("這次沒有設定檔工具卡: only the two columns in the card", () => {
    renderCard({ keys: ["single_label"] });

    expect(screen.getByRole("heading", { name: "標記設定" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "標記預覽" })).toBeInTheDocument();
    // The prototype's .s2-layout gap is --space-md (16px).
    expect(screen.getByTestId("label-config-workspace").className).toMatch(
      /(?:^|\s)gap-\(--space-md\)(?:\s|$)/,
    );
    expect(screen.queryByRole("button", { name: /儲存|範本|上傳/ })).toBeNull();
    expect(screen.queryByText(/Code/)).toBeNull();
  });

  it("[03-02-S77] disables Next and names the cleared label, pointing the field at the message", async () => {
    const { user, next } = renderCard({ keys: ["single_label"] });
    const name = screen.getByRole("textbox", { name: "標籤選項 1" });

    await user.clear(name);

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 單一標籤：請完成所有必填欄位");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("請完成所有必填欄位");
    expect(fieldErrors()).toEqual(["請完成所有必填欄位"]);
  });

  it("[03-02-S144] stops a minimum not below the maximum, naming the dimension", async () => {
    const { user, next } = renderCard({ keys: ["single_dimension"] });
    const min = screen.getByRole("spinbutton", { name: "最小值" });

    await user.clear(min);
    await user.type(min, "5");
    const max = screen.getByRole("spinbutton", { name: "最大值" });
    await user.clear(max);
    await user.type(max, "1");

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 單維度：「score」的最小值要小於最大值");
    expect(min).toHaveAttribute("aria-invalid", "true");
  });

  it("[03-02-S145] stops a step not above 0", async () => {
    const { user, next } = renderCard({ keys: ["single_dimension"] });
    const step = screen.getByRole("spinbutton", { name: "間距" });

    await user.clear(step);
    await user.type(step, "0");

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("「score」的間距要大於 0");
    expect(step).toHaveAccessibleDescription(/間距要大於 0/);
  });

  it("間距大於範圍時擋下: under the step field and once below the panels", async () => {
    const { user, next } = renderCard({ keys: ["single_dimension"] });
    await setNumber(user, "最大值", "6");

    const step = await setNumber(user, "間距", "7");

    const sentence = "「score」的間距不能大於最大值與最小值的差（5）";
    expect(next()).toBeDisabled();
    expect(fieldErrors()).toEqual([sentence]);
    expect(blocker()).toHaveTextContent(`1. 單維度：${sentence}`);
    expect(step).toHaveAttribute("aria-invalid", "true");
    expect(step).toHaveAccessibleDescription(sentence);
    expect(document.querySelectorAll("[aria-invalid]")).toHaveLength(1);
    // Told once: only the line below the panels is live.
    expect(screen.getByTestId("settings-field-error").closest("[aria-live]")).toBeNull();

    // 改好之後兩處一起消失
    await setNumber(user, "間距", "5");
    expect(fieldErrors()).toEqual([]);
    expect(blocker()).toBeNull();
    expect(step).not.toHaveAttribute("aria-invalid");
    expect(step).not.toHaveAttribute("aria-describedby");
    expect(next()).toBeEnabled();
  });

  it("最小值不小於最大值時只報最小值: the step says nothing", async () => {
    const { user } = renderCard({ keys: ["single_dimension"] });
    await setNumber(user, "最小值", "5");
    await setNumber(user, "最大值", "1");
    await setNumber(user, "間距", "7");

    expect(fieldErrors()).toEqual(["「score」的最小值要小於最大值"]);
    expect(screen.getByRole("spinbutton", { name: "間距" })).not.toHaveAttribute("aria-invalid");
    expect(blocker()).toHaveTextContent("1. 單維度：「score」的最小值要小於最大值");
  });

  it("多維度的每個維度各自檢查, and every wrong field has its own message", async () => {
    const { user } = renderCard({ keys: ["multi_dimension"] });
    const [valence, arousal] = screen.getAllByTestId("regression-dimension-settings-card");
    if (valence === undefined || arousal === undefined) throw new Error("two cards expected");
    await setNumber(user, "最大值", "6", arousal);
    await setNumber(user, "間距", "7", arousal);

    const sentence = "「arousal」的間距不能大於最大值與最小值的差（5）";
    expect(fieldErrors()).toEqual([sentence]);
    expect(within(arousal).getByText(sentence)).toBeInTheDocument();

    await setNumber(user, "間距", "0", valence);
    expect(fieldErrors()).toEqual(["「valence」的間距要大於 0", sentence]);
    expect(blocker()).toHaveTextContent("1. 多維度：「valence」的間距要大於 0");
  });

  it("[03-02-S146] stops a multi dimension with no dimension, describing the group and the add button", async () => {
    const { user, next } = renderCard({ keys: ["multi_dimension"] });

    await user.click(screen.getAllByRole("button", { name: "移除維度" })[0] ?? document.body);
    await user.click(screen.getByRole("button", { name: "移除維度" }));

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 多維度：多維度至少要有一個維度");
    expect(fieldErrors()).toEqual(["多維度至少要有一個維度"]);
    expect(screen.getByRole("group", { name: "維度設定" })).toHaveAccessibleDescription(
      "多維度至少要有一個維度",
    );
    expect(screen.getByRole("button", { name: /新增維度/ })).toHaveAccessibleDescription(
      /至少要有一個維度/,
    );
  });

  it("[03-02-S147] stops a blank label name", async () => {
    const { user, next } = renderCard({ keys: ["sequence_tagging"] });
    const name = screen.getByRole("textbox", { name: "標籤類型 2" });

    await user.clear(name);
    await user.type(name, "   ");

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("請完成所有必填欄位");
    expect(name).toHaveAttribute("aria-invalid", "true");
  });

  it("[03-02-S148] keeps all 101 characters of an instruction and stops it", async () => {
    const { user, next } = renderCard({ keys: ["free_text"] });
    const output = screen.getByRole("textbox", { name: "作答區說明" });

    await user.clear(output);
    await user.click(output);
    await user.paste("字".repeat(101));

    expect(output).toHaveValue("字".repeat(101));
    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 自由文字：「作答區說明」不可超過 100 字");
    expect(output).toHaveAttribute("aria-invalid", "true");
    expect(output).toHaveAccessibleDescription("「作答區說明」不可超過 100 字");
  });

  it("[03-02-S149] stops a blank instruction", async () => {
    const { user, next } = renderCard({ keys: ["free_text"] });

    await user.clear(screen.getByRole("textbox", { name: "輸入區說明" }));

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 自由文字：請完成所有必填欄位");
  });

  it("兩個面板都有問題時只列第一個: names only the first panel's problem", async () => {
    const { user } = renderCard({ keys: ["single_label", "free_text"] });

    await user.clear(screen.getByRole("textbox", { name: "輸入區說明" }));
    await user.clear(screen.getByRole("textbox", { name: "標籤選項 1" }));

    expect(blocker()).toHaveTextContent("1. 單一標籤：請完成所有必填欄位");
    expect(screen.getAllByTestId("step-two-blocker")).toHaveLength(1);
    expect(fieldErrors()).toEqual(["請完成所有必填欄位", "請完成所有必填欄位"]);
  });

  it("收合的面板有問題時訊息照樣出現: the message shows and the collapsed panel stays closed", () => {
    const { next } = renderCard({
      keys: ["single_label", "single_dimension", "free_text"],
      patch: { free_text: { input_instruction: "" } },
    });

    expect(blocker()).toHaveTextContent("3. 自由文字：請完成所有必填欄位");
    expect(screen.getByRole("button", { name: "3. 自由文字" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByRole("button", { name: "3. 自由文字" })).toHaveAccessibleDescription(
      "3. 自由文字：請完成所有必填欄位",
    );
    expect(screen.getByRole("button", { name: "1. 單一標籤" })).not.toHaveAttribute(
      "aria-describedby",
    );
    expect(next()).toBeDisabled();
  });

  it("[03-02-S150] (rule half on screen) shows the declaration's message for allow_overlapping", () => {
    renderCard({
      keys: ["sequence_tagging"],
      patch: { sequence_tagging: { allow_overlapping: false } },
    });

    expect(blocker()).toHaveTextContent(
      "1. 序列標註：序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。",
    );
  });

  it("names the list dimension in a range message, and edits stay on that card", async () => {
    const { user, next } = renderCard({ keys: ["multi_dimension"] });
    const [valence] = screen.getAllByTestId("regression-dimension-settings-card");
    if (valence === undefined) throw new Error("two cards expected");
    const min = within(valence).getByRole("spinbutton", { name: "最小值" });

    await user.clear(min);
    await user.type(min, "9");

    expect(next()).toBeDisabled();
    expect(blocker()).toHaveTextContent("1. 多維度：「valence」的最小值要小於最大值");
    expect(min).toHaveAttribute("aria-invalid", "true");

    const step = within(valence).getByRole("spinbutton", { name: "間距" });
    await user.clear(min);
    await user.type(min, "1");
    await user.clear(step);
    await user.type(step, "0");
    expect(blocker()).toHaveTextContent("1. 多維度：「valence」的間距要大於 0");
    await user.clear(within(valence).getByRole("textbox", { name: "維度名稱" }));
    await user.type(within(valence).getByRole("textbox", { name: "維度名稱" }), "愉悅");
    expect(blocker()).toHaveTextContent("「愉悅」的間距要大於 0");
  });

  it("shows the required message for any other problem, such as a value of the wrong type", () => {
    renderCard({ keys: ["multi_label"], patch: { multi_label: { max_selections: "two" } } });

    expect(blocker()).toHaveTextContent("1. 多標籤：請完成所有必填欄位");
  });
});

describe("the switch for 無法判定", () => {
  const FIXED = {
    "zh-TW": "這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。",
    en: "Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.",
  };
  const NAMES = {
    "zh-TW": { name: "允許無法判定 (Bypass)", on: "已啟用", off: "已停用", tick: /^無法判定/ },
    en: {
      name: 'Allow "Unable to determine (Bypass)"',
      on: "Enabled",
      off: "Disabled",
      tick: /^Unable to determine/,
    },
  };

  afterEach(async () => {
    await i18n.changeLanguage("zh-TW");
  });

  it.each(
    ["sequence_tagging", "entity_recognition", "relation_identification"].flatMap((key) => [
      [key, "zh-TW"] as const,
      [key, "en"] as const,
    ]),
  )("[03-02-S273] cannot be turned off for %s, and says why in %s", async (key, language) => {
    await i18n.changeLanguage(language);
    const { user, next } = renderCard({
      keys: [key],
      options: language === "en" ? OPTIONS_EN : OPTIONS_ZH,
    });
    const words = NAMES[language];
    const toggle = screen.getByRole("switch", { name: words.name });
    const expectOn = () => {
      expect(toggle).toBeChecked();
      expect(toggle).toHaveAttribute("aria-disabled", "true");
      expect(toggle).toHaveAccessibleDescription(`${words.on} ${FIXED[language]}`);
      expect(screen.getByRole("button", { name: words.tick })).toBeInTheDocument();
    };

    expectOn();
    await user.click(toggle);
    await user.click(screen.getByText(words.name));
    expectOn();
    toggle.focus();
    expect(toggle).toHaveFocus();
    await user.keyboard(" ");
    await user.keyboard("{Enter}");
    expectOn();
    expect(screen.getByText(FIXED[language])).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it.each(["single_label", "multi_label", "single_dimension", "multi_dimension", "free_text"])(
    "其他五種照樣可以關掉: %s",
    async (key) => {
      const { user } = renderCard({ keys: [key] });
      const toggle = screen.getByRole("switch", { name: NAMES["zh-TW"].name });
      expect(toggle).not.toHaveAttribute("aria-disabled");
      expect(screen.queryByText(FIXED["zh-TW"])).toBeNull();

      await user.click(toggle);

      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAccessibleDescription("已停用");
      expect(screen.queryByRole("button", { name: NAMES["zh-TW"].tick })).toBeNull();
    },
  );
});
