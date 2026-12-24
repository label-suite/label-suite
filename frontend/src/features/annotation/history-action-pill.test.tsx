/**
 * The pill of one history action (annotator-list-view ui-design §處理狀況; spec
 * 04-01 §處理狀況 第 55–58 條). The values are prepared here: which ones a
 * person gets is the platform's decision (the reviewer's list is #776).
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { HistoryActionPill } from "./history-action-pill";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("HistoryActionPill", () => {
  it.each(["zh-TW", "en"] as const)(
    "[04-01-S108] 退場的舊動作原樣顯示: the English value as it is, neutral, in %s",
    async (language) => {
      await changeInterfaceLanguage(language);
      render(<HistoryActionPill action="skipped" />);

      const pill = screen.getByText("skipped");
      expect(pill).toHaveAttribute("data-tone", "neutral");
      expect(pill).not.toHaveClass("uppercase", "capitalize");
    },
  );

  it.each([
    ["saved", "已存草稿", "Draft saved"],
    ["rejected", "審核退回", "Returned in review"],
  ])(
    "[04-01-S109] 退場但有標籤的兩個仍顯示中文: %s is %s, neutral",
    async (action, chinese, english) => {
      const { unmount } = render(<HistoryActionPill action={action} />);
      expect(screen.getByText(chinese)).toHaveAttribute("data-tone", "neutral");
      unmount();

      await changeInterfaceLanguage("en");
      render(<HistoryActionPill action={action} />);
      expect(screen.getByText(english)).toHaveAttribute("data-tone", "neutral");
    },
  );

  it("shows what a reviewer sees by name and tone, too", () => {
    render(<HistoryActionPill action="bypassed" />);
    expect(screen.getByText("無法裁決")).toHaveAttribute("data-tone", "error");
  });
});
