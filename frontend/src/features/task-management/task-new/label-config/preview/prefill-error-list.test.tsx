/**
 * The error list of the pre-annotations left out (spec task-label-config
 * 「項目對的預標記依段落落位」; ui-design §沒帶入的預標記; clarification Q4).
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import type { RejectedAnnotation } from "../prefill/check-prefill-positions";
import { PrefillErrorList } from "./prefill-error-list";

const at = (
  segment: RejectedAnnotation["segment"],
  reason: RejectedAnnotation["reason"],
): RejectedAnnotation => ({ column: "spans", segment, start: 6, end: 8, reason });

const REASONS = [
  at(0, "outOfRange"),
  at(null, "missingSegment"),
  at("invalid", "unknownSegment"),
  at(2, "unknownSegment"),
];
const NAMES = ["premise", "hypothesis"];

const lines = () =>
  screen.getAllByTestId("sequence-span-prefill-error").map((line) => line.textContent);

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("PrefillErrorList", () => {
  it("words each reason of an item pair, in order", () => {
    render(<PrefillErrorList rejected={REASONS} itemNames={NAMES} />);

    expect(lines()).toEqual([
      "「premise」的預標記 offset (6, 8) 超出文本範圍，已略過該筆。",
      "預標記 offset (6, 8) 沒有記是哪一段文字，已略過該筆。",
      "預標記 offset (6, 8) 記的段落不存在，已略過該筆。",
      "預標記 offset (6, 8) 記的段落不存在，已略過該筆。",
    ]);
  });

  it("英文介面的三種原因: words them in English", async () => {
    await i18n.changeLanguage("en");
    render(<PrefillErrorList rejected={REASONS.slice(0, 3)} itemNames={NAMES} />);

    expect(lines()).toEqual([
      'Pre-annotation offset (6, 8) in "premise" falls outside the text and was skipped.',
      "Pre-annotation offset (6, 8) does not say which text it belongs to and was skipped.",
      "Pre-annotation offset (6, 8) refers to a text that does not exist and was skipped.",
    ]);
  });

  it("names no item for a single item, in both languages", async () => {
    const { rerender } = render(<PrefillErrorList rejected={[at(null, "outOfRange")]} />);
    expect(lines()).toEqual(["預標記 offset (6, 8) 超出文本範圍，已略過該筆。"]);

    await i18n.changeLanguage("en");
    rerender(<PrefillErrorList rejected={[at(null, "outOfRange")]} />);

    expect(lines()).toEqual([
      "Pre-annotation offset (6, 8) falls outside the text and was skipped.",
    ]);
  });

  it("改名後錯誤清單的名稱跟著變, as typed", () => {
    const rejected = [at(1, "outOfRange")];
    const { rerender } = render(<PrefillErrorList rejected={rejected} itemNames={NAMES} />);

    rerender(<PrefillErrorList rejected={rejected} itemNames={["premise", "假設 <A&B>"]} />);

    expect(lines()).toEqual(["「假設 <A&B>」的預標記 offset (6, 8) 超出文本範圍，已略過該筆。"]);
  });

  it("draws nothing when nothing was left out", () => {
    const { container } = render(<PrefillErrorList rejected={[]} itemNames={NAMES} />);

    expect(container).toBeEmptyDOMElement();
  });
});
