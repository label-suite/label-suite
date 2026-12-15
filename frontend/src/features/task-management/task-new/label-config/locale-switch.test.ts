/**
 * Switching the language under step two's settings (design D3; clarification
 * Q13; spec task-label-config 「設定內容的語言切換」).
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_EN, OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultValues } from "./label-config.test-helper";
import { switchLocale } from "./locale-switch";

const KEYS = ["free_text", "single_label"];

function input(settings = defaultValues(KEYS)) {
  return {
    outputTypeKeys: KEYS,
    outputSettings: settings,
    seeded: [] as [string, string][],
    editorStatus: "synced" as const,
  };
}

describe("switchLocale", () => {
  it("切換語言換標籤文字: both instructions still at the Chinese default turn English", () => {
    const switched = switchLocale(input(), OPTIONS_ZH, OPTIONS_EN);

    expect(switched.free_text).toMatchObject({
      input_instruction: "Read the following content",
      output_instruction: "Enter your response",
    });
  });

  it("只換仍是預設值的欄位: an edited instruction stays", () => {
    const values = defaultValues(KEYS);
    const edited = {
      ...values,
      free_text: { ...values.free_text, output_instruction: "請寫摘要" },
    };

    const switched = switchLocale(input(edited), OPTIONS_ZH, OPTIONS_EN);

    expect(switched.free_text).toMatchObject({
      input_instruction: "Read the following content",
      output_instruction: "請寫摘要",
    });
  });

  it("帶入的值不換: a prefilled field stays even when it equals the default", () => {
    const switched = switchLocale(
      { ...input(), seeded: [["free_text", "input_instruction"]] },
      OPTIONS_ZH,
      OPTIONS_EN,
    );

    expect(switched.free_text).toMatchObject({
      input_instruction: "請閱讀以下內容",
      output_instruction: "Enter your response",
    });
  });

  it.each(["unsaved", "error"] as const)(
    "有未儲存改動時切語言不覆寫: an editor that is %s keeps every value",
    (editorStatus) => {
      const values = defaultValues(KEYS);

      expect(switchLocale({ ...input(values), editorStatus }, OPTIONS_ZH, OPTIONS_EN)).toBe(values);
    },
  );

  it("returns the same settings when nothing changes", () => {
    const values = defaultValues(KEYS);

    expect(switchLocale(input(values), OPTIONS_ZH, OPTIONS_ZH)).toBe(values);
  });
});
