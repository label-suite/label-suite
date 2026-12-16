/** 整頁載入失敗顯示重試 (spec task-detail; approved screen 1): the three sentences and an outline Retry. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TaskPageLoadError } from "./task-page-load-error";

describe("TaskPageLoadError", () => {
  it("shows the title, the description and Retry, top to bottom", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<TaskPageLoadError onRetry={onRetry} />);

    const card = screen.getByTestId("task-page-load-error");
    const title = screen.getByRole("heading", { level: 2, name: "任務詳情載入失敗" });
    const description = screen.getByText("請重試或稍後再回到任務詳情。");
    const retry = screen.getByRole("button", { name: "重試" });
    expect(card).toContainElement(title);
    expect(
      title.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      description.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(retry).toHaveAttribute("data-variant", "outline");

    await user.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
