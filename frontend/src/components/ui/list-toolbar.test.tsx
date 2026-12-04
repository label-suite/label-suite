/**
 * List Toolbar (design/system list-toolbar.md; user-management ui-design §元件樹
 * UserListToolbar): a search box with a leading icon, native selects drawn with
 * the Input outline, and actions pushed to the right; stacked on a phone.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ListToolbar, ListToolbarActions, ListToolbarSearch, NativeSelect } from "./list-toolbar";

describe("ListToolbar", () => {
  it("stacks its parts on a phone and lines them up from 768px", () => {
    render(<ListToolbar data-testid="bar" />);

    expect(screen.getByTestId("bar")).toHaveClass("flex-col", "md:flex-row");
  });

  it("names the search box and hides its icon from assistive technology", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <ListToolbar>
        <ListToolbarSearch
          aria-label="搜尋使用者"
          placeholder="搜尋姓名或 Email…"
          onChange={onChange}
        />
      </ListToolbar>,
    );

    const box = screen.getByRole("searchbox", { name: "搜尋使用者" });
    expect(box).toHaveAttribute("placeholder", "搜尋姓名或 Email…");
    expect(box.parentElement?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await user.type(box, "mei");
    expect(onChange).toHaveBeenCalled();
  });

  it("caps the search box at 360px from 768px", () => {
    render(<ListToolbarSearch aria-label="搜尋使用者" />);

    expect(screen.getByRole("searchbox").parentElement).toHaveClass("md:max-w-90");
  });

  it("pushes its actions to the right end from 768px", () => {
    render(<ListToolbarActions data-testid="actions" />);

    expect(screen.getByTestId("actions")).toHaveClass("md:ml-auto");
  });

  it("keeps its actions at their natural width, right-aligned, on a phone (maintainer 2026-12-04)", () => {
    render(<ListToolbarActions data-testid="actions" />);

    const actions = screen.getByTestId("actions");
    expect(actions).toHaveClass("flex-row", "justify-end");
    expect(actions).not.toHaveClass("flex-col");
  });
});

describe("NativeSelect", () => {
  it("is a named native select with a decorative chevron, changed by keyboard", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <NativeSelect aria-label="角色篩選" defaultValue="" onChange={onChange}>
        <option value="">全部角色</option>
        <option value="user">平台成員</option>
      </NativeSelect>,
    );

    const select = screen.getByRole("combobox", { name: "角色篩選" });
    expect(select.parentElement?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await user.selectOptions(select, "user");
    expect(select).toHaveValue("user");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("draws the control outline and a focus ring from semantic colours", () => {
    render(
      <NativeSelect aria-label="角色篩選">
        <option>全部角色</option>
      </NativeSelect>,
    );

    expect(screen.getByRole("combobox")).toHaveClass(
      "border-input",
      "appearance-none",
      "focus-visible:ring-[3px]",
    );
  });

  it("has a smaller size for the pagination bar", () => {
    render(
      <NativeSelect aria-label="每頁顯示" size="sm">
        <option>20</option>
      </NativeSelect>,
    );

    expect(screen.getByRole("combobox")).toHaveAttribute("data-size", "sm");
  });
});
