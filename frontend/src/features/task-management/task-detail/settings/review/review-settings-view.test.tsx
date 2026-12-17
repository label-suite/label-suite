/**
 * The review settings' view (spec task-settings 「審核設定的檢視只有兩列」).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReviewSettingsView } from "./review-settings-view";

function labels(): string[] {
  return screen.getAllByTestId("settings-row-label").map((label) => label.textContent);
}

describe("ReviewSettingsView", () => {
  it("has only the two rows with their counts", () => {
    render(<ReviewSettingsView review={{ reviewerCount: 2, arbiterCount: 1 }} />);

    expect(labels()).toEqual(["審核員", "仲裁者"]);
    expect(screen.getByText("已勾選 2 人")).toBeInTheDocument();
    expect(screen.getByText("仲裁者 1 人")).toBeInTheDocument();
  });

  it("words an empty roster as none ticked and no arbiter", () => {
    render(<ReviewSettingsView review={{ reviewerCount: 0, arbiterCount: 0 }} />);

    expect(screen.getByText("未勾選審核員")).toBeInTheDocument();
    expect(screen.getByText("未指定仲裁者")).toBeInTheDocument();
  });

  it("never shows the four former review fields", () => {
    render(<ReviewSettingsView review={{ reviewerCount: 1, arbiterCount: 0 }} />);

    for (const gone of ["每筆資料審核員數", "審核指派方式", "一致即定案", "第三人仲裁"]) {
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
    }
  });
});
