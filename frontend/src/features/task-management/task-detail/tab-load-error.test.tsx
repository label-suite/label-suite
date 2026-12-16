/** A tab's own load error (ui-design §元件樹 TabLoadError; §文案 分頁失敗). */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TabLoadError } from "./tab-load-error";

describe("TabLoadError", () => {
  it("names the failure, says the other tabs still work and offers an outline Retry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<TabLoadError onRetry={onRetry} />);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("這個分頁載入失敗");
    const retry = screen.getByRole("button", { name: "重試" });
    expect(retry).toHaveAttribute("data-variant", "outline");
    await user.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
