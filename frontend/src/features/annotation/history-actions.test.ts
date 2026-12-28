/**
 * The names and tones of the history actions (annotator-list-view ui-design
 * §處理狀況; spec 04-01 §處理狀況 第 54–59 條): one copy, in both languages.
 */
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, i18n } from "@/lib/i18n";

import { historyActionLook } from "./history-actions";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** The word shown for `action` in the current language. */
function word(action: string): string {
  const { labelKey } = historyActionLook(action);
  return labelKey === null ? action : i18n.t(labelKey, { ns: "common" });
}

const ACTIONS = [
  ["draft_saved", "已存草稿", "Draft saved", "warning"],
  ["submitted", "已送出", "Submitted", "cta"],
  ["modified", "審核修正", "Modified in review", "info"],
  ["accepted", "審核通過", "Approved in review", "success"],
  ["bypassed", "無法裁決", "Cannot adjudicate", "error"],
  ["adjudicated", "仲裁定案", "Settled by arbitration", "primary"],
  ["exception_resolved", "例外收尾", "Closed as exception", "official"],
  ["excluded", "已排除", "Excluded", "ink"],
] as const;

describe("historyActionLook", () => {
  it.each(ACTIONS)("names %s %s, in English %s, in a tone of its own", async (...row) => {
    const [action, chinese, english, tone] = row;
    expect(word(action)).toBe(chinese);
    expect(historyActionLook(action).tone).toBe(tone);
    await changeInterfaceLanguage("en");
    expect(word(action)).toBe(english);
  });

  it("gives no two current actions the same tone", () => {
    const tones = ACTIONS.map(([action]) => historyActionLook(action).tone);
    expect(new Set(tones).size).toBe(ACTIONS.length);
  });

  it("[04-01-S110] 無法裁決的文案同源: the word is the review decision's own, in both languages", async () => {
    const key = "annotation.reviewDecisions.bypassed";
    expect(historyActionLook("bypassed").labelKey).toBe(key);
    for (const language of ["zh-TW", "en"] as const) {
      await changeInterfaceLanguage(language);
      const decision = i18n.t(key, { ns: "common" });
      expect(word("bypassed")).toBe(decision);
      const actions: unknown = i18n.getResource(language, "common", "annotation.historyActions");
      expect(actions).toBeTypeOf("object");
      expect(Object.values(actions as Record<string, string>)).not.toContain(decision);
    }
  });

  it.each(["skipped", "toString", "constructor", "Some Old Value"])(
    "has no name for %s, a value outside the set, and leaves it neutral",
    (action) => {
      expect(historyActionLook(action)).toEqual({ labelKey: null, tone: "neutral" });
    },
  );
});
