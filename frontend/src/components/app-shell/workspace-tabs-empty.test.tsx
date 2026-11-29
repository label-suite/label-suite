/**
 * The content area's empty state when no tab is open (workspace-tabs task 3.1;
 * specs workspace-tabs 「沒有任何頁籤時顯示空狀態」「小螢幕的空狀態說明」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WorkspaceTabsEmpty } from "./workspace-tabs-empty";

describe("WorkspaceTabsEmpty", () => {
  it("shows the title, the desktop sentence and the way back", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(<WorkspaceTabsEmpty viewport="desktop" onBackToDashboard={onBack} />);

    const title = screen.getByText("沒有開啟的頁籤");
    expect(title).toHaveAttribute("id", "workspace-tabs-empty-title");
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(screen.getByText("從左側選單開啟一個頁面，它會出現在這裡。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "回儀表板" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("小螢幕的空狀態說明: points at the menu at the bottom", () => {
    render(<WorkspaceTabsEmpty viewport="mobile" onBackToDashboard={vi.fn()} />);

    expect(screen.getByText("從下方選單開啟一個頁面，它會出現在這裡。")).toBeInTheDocument();
    expect(screen.getByText("沒有開啟的頁籤")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "回儀表板" })).toBeInTheDocument();
  });

  it("draws the Layers icon of ui-design", () => {
    render(<WorkspaceTabsEmpty viewport="desktop" onBackToDashboard={vi.fn()} />);

    expect(document.querySelector("svg.lucide-layers")).not.toBeNull();
  });
});
