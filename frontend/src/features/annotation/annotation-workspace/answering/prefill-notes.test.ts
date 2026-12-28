/** The sentences for what was not brought in (spec 04-02 §畫面上的字面; ui-design §字面). */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { skippedText } from "./prefill-notes";
import type { SkippedPrefill } from "./read-prefill";

const zh = i18n.getFixedT("zh-TW", "annotationWorkspace");
const en = i18n.getFixedT("en", "annotationWorkspace");
const names = ["原文", "譯文"];
const at = (
  reason: SkippedPrefill["reason"],
  start: number,
  end: number,
  segment: number | null = null,
) => ({
  reason,
  start,
  end,
  segment,
});

describe("沒帶入的預標記", () => {
  it.each([
    [
      at("pastEnd", 18, 25),
      "預標記（18–25）超出原始文本範圍，未帶入",
      "Pre-annotation (18–25) falls outside the text and was not loaded.",
    ],
    [
      at("pastEnd", 18, 25, 1),
      "「譯文」的預標記（18–25）超出原始文本範圍，未帶入",
      'Pre-annotation (18–25) in "譯文" falls outside the text and was not loaded.',
    ],
    [
      at("overlap", 3, 8),
      "預標記（3–8）與前面的預標記相交，未帶入",
      "Pre-annotation (3–8) overlaps an earlier one and was not loaded.",
    ],
    [
      at("invalidRange", 5, 5),
      "預標記 offset (5, 5) 超出文本範圍，已略過該筆。",
      "Pre-annotation offset (5, 5) falls outside the text and was skipped.",
    ],
    [
      at("invalidRange", -1, 2, 0),
      "「原文」的預標記 offset (-1, 2) 超出文本範圍，已略過該筆。",
      'Pre-annotation offset (-1, 2) in "原文" falls outside the text and was skipped.',
    ],
    [
      at("missingSegment", 0, 2),
      "預標記 offset (0, 2) 沒有記是哪一段文字，已略過該筆。",
      "Pre-annotation offset (0, 2) does not say which text it belongs to and was skipped.",
    ],
    [
      at("unknownSegment", 0, 2, 2),
      "預標記 offset (0, 2) 記的段落不存在，已略過該筆。",
      "Pre-annotation offset (0, 2) refers to a text that does not exist and was skipped.",
    ],
    [
      at("missingTurn", 3, 5),
      "預標記 offset (3, 5) 沒有記是哪一則發言，已略過該筆。",
      "Pre-annotation offset (3, 5) does not say which turn it belongs to and was skipped.",
    ],
  ])("words %o", (skipped, inChinese, inEnglish) => {
    expect(skippedText(skipped, names, zh)).toBe(inChinese);
    expect(skippedText(skipped, names, en)).toBe(inEnglish);
  });

  it("writes a place without a comma for thousands", () => {
    expect(skippedText(at("pastEnd", 1024, 1030), [], zh)).toContain("1024–1030");
  });
});
