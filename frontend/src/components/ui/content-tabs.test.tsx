/**
 * Desktop Content Tabs (design/system content-tabs.md; user-management
 * ui-design §無障礙要點 分頁): a row of links that switch pages, with the
 * tablist semantics the prototype page adds by hand and a focus outline the
 * prototype lacks (G-05, G-22).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter, Link } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ContentTab, ContentTabButton, ContentTabs } from "./content-tabs";

function Sample() {
  return (
    <MemoryRouter useTransitions={false}>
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

/** A button-type row that switches in place, as the role matrix's layer choice does. */
function ButtonSample() {
  const [current, setCurrent] = useState("system");
  return (
    <ContentTabs kind="buttons" aria-label="角色類型">
      {[
        ["system", "系統角色"],
        ["task", "任務角色"],
      ].map(([value = "", label]) => (
        <ContentTabButton
          key={value}
          active={value === current}
          onClick={() => {
            setCurrent(value);
          }}
        >
          {label}
        </ContentTabButton>
      ))}
    </ContentTabs>
  );
}

describe("ContentTabs, button type (role-settings design D13)", () => {
  it("is a named group of buttons whose current one is pressed, not a tablist", () => {
    render(<ButtonSample />);

    const group = screen.getByRole("group", { name: "角色類型" });
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(within(group).queryAllByRole("tab")).toHaveLength(0);
    expect(within(group).getByRole("button", { name: "系統角色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(group).getByRole("button", { name: "任務角色" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(group).getByRole("button", { name: "系統角色" })).toHaveAttribute(
      "type",
      "button",
    );
  });

  it("moves aria-pressed to the button pressed with the pointer", async () => {
    const user = userEvent.setup();
    render(<ButtonSample />);

    await user.click(screen.getByRole("button", { name: "任務角色" }));

    expect(screen.getByRole("button", { name: "任務角色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "系統角色" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("is reached with Tab and pressed with Enter and Space", async () => {
    const user = userEvent.setup();
    render(<ButtonSample />);

    await user.tab();
    await user.tab();
    const task = screen.getByRole("button", { name: "任務角色" });
    expect(task).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(task).toHaveAttribute("aria-pressed", "true");
    await user.tab({ shift: true });
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: "系統角色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("looks like the link tabs: the same underline and focus outline, keyed on aria-pressed", () => {
    render(<ButtonSample />);

    const current = screen.getByRole("button", { name: "系統角色" });
    expect(current).toHaveClass(
      "focus-visible:ring-[3px]",
      "aria-pressed:text-primary",
      "border-b-2",
    );
    expect(current).toHaveAttribute("data-state", "active");
  });
});

const TASK_TABS = [
  ["overview", "概覽"],
  ["settings", "設定"],
  ["work-log", "工時紀錄"],
] as const;

/** Props of {@link ArrowSample}. */
interface ArrowSampleProps {
  /** Turn the arrow-key navigation on. */
  arrowKeys?: boolean;
  /** Called with the tab a click selected. */
  onSelect?: (value: string) => void;
}

/** Three link tabs that select themselves when clicked, like the task detail's row. */
function ArrowSample({ arrowKeys = true, onSelect }: ArrowSampleProps) {
  const [current, setCurrent] = useState("overview");
  return (
    <ContentTabs aria-label="任務分頁" arrowKeys={arrowKeys}>
      {TASK_TABS.map(([value, label]) => (
        <ContentTab
          key={value}
          href={`#${value}`}
          active={value === current}
          onClick={(event) => {
            event.preventDefault();
            setCurrent(value);
            onSelect?.(value);
          }}
        >
          {label}
        </ContentTab>
      ))}
    </ContentTabs>
  );
}

function tab(name: string): HTMLElement {
  return screen.getByRole("tab", { name });
}

describe("ContentTabs, arrow keys (task-detail-overview design D9)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps only the selected tab in the Tab order", () => {
    render(<ArrowSample />);

    expect(tab("概覽")).toHaveAttribute("tabIndex", "0");
    expect(tab("設定")).toHaveAttribute("tabIndex", "-1");
    expect(tab("工時紀錄")).toHaveAttribute("tabIndex", "-1");
  });

  it("moves focus to the next tab with the right arrow and clicks it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ArrowSample onSelect={onSelect} />);

    await user.tab();
    expect(tab("概覽")).toHaveFocus();
    await user.keyboard("{ArrowRight}");

    expect(tab("設定")).toHaveFocus();
    expect(tab("設定")).toHaveAttribute("aria-selected", "true");
    expect(tab("設定")).toHaveAttribute("tabIndex", "0");
    expect(tab("概覽")).toHaveAttribute("tabIndex", "-1");
    expect(onSelect).toHaveBeenCalledWith("settings");
  });

  it("wraps from the last tab to the first, and from the first to the last", async () => {
    const user = userEvent.setup();
    render(<ArrowSample />);

    await user.tab();
    await user.keyboard("{ArrowLeft}");
    expect(tab("工時紀錄")).toHaveFocus();
    expect(tab("工時紀錄")).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowRight}");
    expect(tab("概覽")).toHaveFocus();
    expect(tab("概覽")).toHaveAttribute("aria-selected", "true");
  });

  it.each(["Alt", "Control", "Meta", "Shift"])(
    "leaves %s with the right arrow to the browser",
    async (modifier) => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<ArrowSample onSelect={onSelect} />);

      await user.tab();
      await user.keyboard(`{${modifier}>}{ArrowRight}{/${modifier}}`);

      expect(tab("概覽")).toHaveFocus();
      expect(tab("概覽")).toHaveAttribute("aria-selected", "true");
      expect(onSelect).not.toHaveBeenCalled();
    },
  );

  it("scrolls the selected tab into view when it mounts and when it changes", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const user = userEvent.setup();
    render(<ArrowSample />);

    expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(scroll.mock.contexts.at(-1)).toBe(tab("概覽"));

    await user.tab();
    await user.keyboard("{ArrowRight}");

    expect(scroll.mock.contexts.at(-1)).toBe(tab("設定"));
  });

  it("behaves as before without arrowKeys: every tab in the Tab order, arrows ignored, no scrolling", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ArrowSample arrowKeys={false} onSelect={onSelect} />);

    for (const [, label] of TASK_TABS) {
      expect(tab(label)).not.toHaveAttribute("tabIndex");
    }
    await user.tab();
    await user.keyboard("{ArrowRight}");

    expect(tab("概覽")).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
    expect(scroll).not.toHaveBeenCalled();
  });
});
