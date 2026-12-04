/**
 * Desktop Content Tabs (design/system content-tabs.md; user-management
 * ui-design §無障礙要點 分頁): a row of links that switch pages, with the
 * tablist semantics the prototype page adds by hand and a focus outline the
 * prototype lacks (G-05, G-22).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Link } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { ContentTab, ContentTabs } from "./content-tabs";

function Sample() {
  return (
    <MemoryRouter>
      <ContentTabs aria-label="管理功能分頁">
        <ContentTab active asChild>
          <Link to="/admin/user-management">使用者管理</Link>
        </ContentTab>
        <ContentTab asChild>
          <Link to="/admin/role-settings">角色設定</Link>
        </ContentTab>
      </ContentTabs>
    </MemoryRouter>
  );
}

describe("ContentTabs", () => {
  it("is a named tablist whose current tab is selected", () => {
    render(<Sample />);

    const list = screen.getByRole("tablist", { name: "管理功能分頁" });
    expect(list).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "使用者管理" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "角色設定" })).toHaveAttribute("aria-selected", "false");
  });

  it("keeps the links as links, reachable with Tab in order", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.tab();
    expect(screen.getByRole("tab", { name: "使用者管理" })).toHaveFocus();
    await user.tab();
    const roles = screen.getByRole("tab", { name: "角色設定" });
    expect(roles).toHaveFocus();
    expect(roles).toHaveAttribute("href", "/admin/role-settings");
  });

  it("draws a focus outline and the current tab's underline from semantic colours", () => {
    render(<Sample />);

    const current = screen.getByRole("tab", { name: "使用者管理" });
    expect(current).toHaveClass("focus-visible:ring-[3px]", "aria-selected:text-primary");
    expect(current).toHaveAttribute("data-state", "active");
  });

  it("scrolls sideways instead of wrapping on a narrow screen", () => {
    render(<Sample />);

    expect(screen.getByRole("tablist")).toHaveClass("overflow-x-auto", "flex-nowrap");
  });
});
