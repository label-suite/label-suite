/**
 * List Toolbar (design/system list-toolbar.md; user-management ui-design §元件樹
 * UserListToolbar): a search box with a leading icon, native selects drawn with
 * the Input outline, and actions pushed to the right; stacked on a phone.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./button";
import {
  ListToolbar,
  ListToolbarActions,
  ListToolbarClear,
  ListToolbarSearch,
  NativeSelect,
} from "./list-toolbar";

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

describe("the layouts a list chooses (list-controls design D6)", () => {
  const PLAIN =
    "flex flex-col items-stretch gap-(--space-sm) md:flex-row md:flex-wrap md:items-center";

  it("沒有選用時不變: the row, the search box and the actions keep their classes", () => {
    render(
      <ListToolbar data-testid="bar">
        <ListToolbarSearch aria-label="搜尋" />
        <ListToolbarActions data-testid="actions" />
      </ListToolbar>,
    );

    expect(screen.getByTestId("bar").className).toBe(PLAIN);
    expect(screen.getByRole("searchbox").parentElement?.className).toBe(
      "relative w-full md:max-w-90 md:min-w-55 md:flex-1",
    );
    expect(screen.getByRole("searchbox")).toHaveClass("h-10", "pl-9");
    expect(screen.getByTestId("actions").className).toBe(
      "flex flex-row flex-wrap justify-end gap-(--space-sm) md:ml-auto",
    );
  });

  it("filters: what is in it lines up at 44px, 36px from 768px, the search box first on a phone", () => {
    render(
      <ListToolbar layout="filters" data-testid="bar">
        <ListToolbarClear>清除篩選</ListToolbarClear>
        <ListToolbarSearch aria-label="搜尋" />
        <Button>新增</Button>
      </ListToolbar>,
    );

    const bar = screen.getByTestId("bar");
    expect(bar).toHaveClass("flex", "flex-wrap", "items-center");
    expect(bar).not.toHaveClass("flex-col");
    expect(bar).toHaveClass(
      "[&_[data-slot=input]]:h-11",
      "md:[&_[data-slot=input]]:h-9",
      "[&_[data-slot=button]]:h-11",
      "md:[&_[data-slot=button]]:h-9",
      "[&_[data-slot=button]]:px-3.5",
      "[&>[data-slot=list-toolbar-search]]:order-first",
      "[&>[data-slot=list-toolbar-search]]:basis-full",
      "md:[&>[data-slot=list-toolbar-search]]:order-none",
      "md:[&>[data-slot=list-toolbar-search]]:basis-65",
      "md:[&>[data-slot=list-toolbar-search]]:ml-auto",
    );
    // The order in the page stays: the filters, the search box, the action.
    expect([...bar.children].map((each) => each.getAttribute("data-slot"))).toEqual([
      "list-toolbar-clear",
      "list-toolbar-search",
      "button",
    ]);
  });

  it("sort-only: the row is not there from 768px", () => {
    render(<ListToolbar layout="sort-only" data-testid="bar" />);
    expect(screen.getByTestId("bar")).toHaveClass("flex", "md:hidden");
  });

  it("ListToolbarClear is a plain button of the toolbar's height that the list handles", async () => {
    const onClick = vi.fn();
    render(<ListToolbarClear onClick={onClick}>清除篩選</ListToolbarClear>);
    const clear = screen.getByRole("button", { name: "清除篩選" });

    expect(clear).toHaveAttribute("type", "button");
    expect(clear).toHaveClass("h-11", "md:h-9", "text-primary", "hover:underline");
    await userEvent.setup().click(clear);
    expect(onClick).toHaveBeenCalledTimes(1);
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
