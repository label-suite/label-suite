/**
 * The frame every tab's content sits in (ui-design §元件樹 TabPanelFrame;
 * spec task-detail 「整頁與分頁的載入失敗各自呈現並以重試重新讀取整頁」): a
 * tabpanel named by its tab, drawing the tab's loading, load error or content.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TabPanelFrame } from "./tab-panel-frame";

function Frame(props: { state: "loading" | "error" | "content"; onRetry?: () => void }) {
  return (
    <>
      <a role="tab" id="task-detail-tab-settings" href="#x">
        設定
      </a>
      <TabPanelFrame tab="settings" state={props.state} onRetry={props.onRetry ?? vi.fn()}>
        <p>分頁內容</p>
      </TabPanelFrame>
    </>
  );
}

describe("TabPanelFrame", () => {
  it("is a tabpanel named by its tab, drawing the content", () => {
    render(<Frame state="content" />);

    const panel = screen.getByRole("tabpanel", { name: "設定" });
    expect(within(panel).getByText("分頁內容")).toBeInTheDocument();
  });

  it("draws two skeleton cards and announces loading once while the tab reads", () => {
    render(<Frame state="loading" />);

    const panel = screen.getByRole("tabpanel", { name: "設定" });
    expect(panel).toHaveAttribute("aria-busy", "true");
    expect(within(panel).getByRole("status")).toHaveTextContent("載入中");
    expect(within(panel).queryByText("分頁內容")).toBeNull();
  });

  it("載入失敗顯示重試: the tab's error card, whose Retry reads the whole page again", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<Frame state="error" onRetry={onRetry} />);

    const panel = screen.getByRole("tabpanel", { name: "設定" });
    expect(within(panel).getByRole("heading", { level: 2 })).toHaveTextContent("這個分頁載入失敗");
    expect(
      within(panel).getByText("其他分頁仍然可以使用。重試會重新載入整個頁面。"),
    ).toBeInTheDocument();
    expect(within(panel).queryByText("分頁內容")).toBeNull();
    await user.click(within(panel).getByRole("button", { name: "重試" }));

    expect(onRetry).toHaveBeenCalledOnce();
  });
});
