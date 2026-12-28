/**
 * The 「沒有可處理的審核」 words (annotation-list-shell 8.3; spec 04-01 §沒有可處理
 * 的審核單位 第 82 條, word for word): one copy in `common`, read by the list
 * and by the workspace's final card (04-02).
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { NoActionableReview } from "./no-actionable-review";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("NoActionableReview", () => {
  it("says the title and the explanation in Chinese, word for word, with no button", () => {
    render(<NoActionableReview />);

    expect(screen.getByText("這個任務沒有待你處理的審核")).toBeVisible();
    expect(
      screen.getByText(
        "你在這個任務的審核工作都完成了。有新的標記送出或你取得仲裁資格時，這裡會再出現。",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says them in English, word for word", async () => {
    await changeInterfaceLanguage("en");
    render(<NoActionableReview />);

    expect(screen.getByText("No reviews waiting for you in this task")).toBeVisible();
    expect(
      screen.getByText(
        "You've finished all review work in this task. Items will appear here when there are new submissions or when you become eligible to arbitrate.",
      ),
    ).toBeVisible();
  });
});
