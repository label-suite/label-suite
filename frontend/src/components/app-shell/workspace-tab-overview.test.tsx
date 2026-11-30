/**
 * The workspace-tab overview: trigger and menu (workspace-tabs task 3.1;
 * design D5 「總覽選單的鍵盤路徑」, D6; specs workspace-tabs 「頁籤總覽選單」 and
 * the keyboard scenarios). A combobox filter over a listbox, the row's close
 * button a sibling of its option, a fixed Tab order inside the menu.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ShellViewport, ShellWorkspaceTab } from "./types";
import { WorkspaceTabOverview } from "./workspace-tab-overview";

function plain(id: string, title: string): ShellWorkspaceTab {
  return { id, title, chip: null, name: title, iconNavKey: "dashboard" };
}

const THREE = [
  plain("A", "詳情 Alpha Corpus"),
  plain("B", "標記 新聞情緒標記"),
  plain("C", "儀表板"),
];

/** Props of {@link Harness}. */
interface HarnessProps {
  /** The tabs it starts with. */
  initialTabs?: readonly ShellWorkspaceTab[];
  /** Which layout. */
  viewport?: ShellViewport;
  /** Whether reopen is possible. */
  canReopen?: boolean;
  /** Told about every switch. */
  onActivate?: (id: string) => void;
  /** Told about the menu buttons. */
  onReopen?: () => void;
  /** Told about close all. */
  onCloseAll?: () => void;
}

/** Owns the tabs and the open state the way the layout does; a row close removes the row. */
function Harness({
  initialTabs = THREE,
  viewport = "desktop",
  canReopen = false,
  onActivate = vi.fn(),
  onReopen = vi.fn(),
  onCloseAll = vi.fn(),
}: HarnessProps) {
  const [tabs, setTabs] = useState(initialTabs);
  const [open, setOpen] = useState(false);
  return (
    <>
      <WorkspaceTabOverview
        viewport={viewport}
        tabs={tabs}
        activeId={tabs[1]?.id ?? tabs[0]?.id ?? null}
        canReopen={canReopen}
        open={open}
        onOpenChange={setOpen}
        onActivate={(id) => {
          onActivate(id);
          setOpen(false);
        }}
        onClose={(id) => {
          setTabs((current) => current.filter((each) => each.id !== id));
        }}
        onReopen={onReopen}
        onCloseAll={onCloseAll}
        matchesFilter={(query, id) =>
          (tabs.find((each) => each.id === id)?.title ?? "")
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        }
      />
      <button type="button">elsewhere</button>
    </>
  );
}

function trigger(name = "已開啟 3 頁"): HTMLElement {
  return screen.getByRole("button", { name });
}

function rows(): HTMLElement[] {
  const list = screen.queryByRole("listbox", { name: "已開啟的頁籤" });
  return list === null ? [] : within(list).queryAllByRole("option");
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, name?: string) {
  await user.click(trigger(name));
  return screen.getByTestId("workspace-tab-overview-menu");
}

describe("WorkspaceTabOverview", () => {
  it("[07-02-S42] 總覽選單顯示頁籤數: trigger and menu say 已開啟 3 頁, three rows, active marked", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(trigger()).toHaveTextContent("已開啟 3 頁");
    expect(trigger()).toHaveAttribute("data-testid", "workspace-tab-overview-trigger");

    const menu = await openMenu(user);

    expect(within(menu).getByText("已開啟 3 頁")).toBeInTheDocument();
    expect(rows()).toHaveLength(3);
    const items = screen.getAllByTestId("workspace-tab-overview-item");
    expect(rows().map((row) => row.hasAttribute("aria-current"))).toEqual([false, true, false]);
    for (const item of items) {
      expect(item.querySelector("svg")).not.toBeNull();
      expect(within(item).getByRole("button", { name: /^關閉 / })).toBeInTheDocument();
    }
    expect(within(menu).getByRole("button", { name: "重開剛關閉的" })).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: "全部關閉" })).toBeInTheDocument();
  });

  it("[07-02-S74] 展開選單焦點進篩選框, named 篩選頁籤 over a list named 已開啟的頁籤", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    trigger().focus();

    await user.keyboard("{Enter}");

    const filter = screen.getByRole("combobox", { name: "篩選頁籤" });
    expect(filter).toHaveFocus();
    expect(filter).toHaveAttribute("data-testid", "workspace-tab-overview-filter");
    expect(screen.getByRole("listbox", { name: "已開啟的頁籤" })).toBeInTheDocument();
  });

  it("[07-02-S75] 選單內方向鍵移動反白, without switching", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<Harness onActivate={onActivate} />);
    await openMenu(user);
    const filter = screen.getByRole("combobox", { name: "篩選頁籤" });

    await user.keyboard("{ArrowDown}");
    expect(rows()[0]).toHaveAttribute("aria-selected", "true");
    expect(filter).toHaveAttribute("aria-activedescendant", rows()[0]?.id);
    await user.keyboard("{ArrowDown}");
    expect(rows()[1]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}");
    expect(rows()[0]).toHaveAttribute("aria-selected", "true");
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("[07-02-S76] 選單內 Enter 切換 and closes the menu", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<Harness onActivate={onActivate} />);
    await openMenu(user);

    await user.keyboard("{ArrowDown}{Enter}");

    expect(onActivate).toHaveBeenCalledWith("A");
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();
  });

  it("點總覽選單的項目切換頁籤", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<Harness onActivate={onActivate} />);
    await openMenu(user);

    await user.click(within(rows()[2] ?? document.body).getByText("儀表板"));

    expect(onActivate).toHaveBeenCalledWith("C");
  });

  it("[07-02-S77] 選單內 Esc 關閉, focus back on the trigger", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await openMenu(user);

    await user.keyboard("{Escape}");

    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("filters by the given matcher and says 沒有符合的頁籤 when nothing matches", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await openMenu(user);

    await user.keyboard("alpha");
    expect(rows().map((row) => row.textContent)).toEqual(["詳情 Alpha Corpus"]);
    await user.clear(screen.getByRole("combobox", { name: "篩選頁籤" }));
    await user.keyboard("zzz");
    expect(rows()).toEqual([]);
    expect(screen.getByText("沒有符合的頁籤")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "全部關閉" })).toBeEnabled();
  });

  it("沒有頁籤時展開總覽選單: 沒有開啟的頁籤, close all disabled, reopen enabled", async () => {
    const user = userEvent.setup();
    render(<Harness initialTabs={[]} canReopen />);

    await openMenu(user, "已開啟 0 頁");

    expect(screen.getByText("沒有開啟的頁籤")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "全部關閉" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "重開剛關閉的" })).toBeEnabled();
  });

  it("keeps the Tab order filter -> reopen -> close all -> filter without a highlight", async () => {
    const user = userEvent.setup();
    render(<Harness canReopen />);
    await openMenu(user);
    const filter = screen.getByRole("combobox", { name: "篩選頁籤" });

    await user.tab();
    expect(screen.getByRole("button", { name: "重開剛關閉的" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "全部關閉" })).toHaveFocus();
    await user.tab();
    expect(filter).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "全部關閉" })).toHaveFocus();
  });

  it("puts the highlighted row's close button after the filter, and skips disabled buttons", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await openMenu(user);

    await user.keyboard("{ArrowDown}{ArrowDown}");
    const closes = screen.getAllByTestId("workspace-tab-overview-item-close");
    expect(closes.map((each) => each.tabIndex)).toEqual([-1, 0, -1]);
    await user.tab();
    expect(screen.getByRole("button", { name: "關閉 標記 新聞情緒標記" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "全部關閉" })).toHaveFocus();
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(screen.getByRole("combobox", { name: "篩選頁籤" })).toHaveFocus();
  });

  it("keeps the menu open after closing a row and focuses the row that takes its place", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await openMenu(user);

    await user.keyboard("{ArrowDown}");
    await user.tab();
    await user.keyboard("{Enter}");

    expect(screen.getByTestId("workspace-tab-overview-menu")).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
    expect(screen.getByRole("button", { name: "關閉 標記 新聞情緒標記" })).toHaveFocus();
    expect(rows()[0]).toHaveAttribute("aria-selected", "true");
  });

  it("moves to the row above after closing the last row, and back to the filter when empty", async () => {
    const user = userEvent.setup();
    render(<Harness initialTabs={[plain("A", "甲"), plain("B", "乙")]} />);
    await openMenu(user, "已開啟 2 頁");

    await user.click(screen.getByRole("button", { name: "關閉 乙" }));
    expect(screen.getByRole("button", { name: "關閉 甲" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(rows()).toEqual([]);
    expect(screen.getByRole("combobox", { name: "篩選頁籤" })).toHaveFocus();
  });

  it("小螢幕: the trigger shows N 頁 and is named 已開啟 N 頁; the menu is not wider than the screen", async () => {
    const user = userEvent.setup();
    render(<Harness viewport="mobile" />);

    expect(trigger()).toHaveTextContent(/^3 頁$/);
    const menu = await openMenu(user);
    expect(menu).toHaveClass("max-w-[calc(100vw-var(--space-lg))]");
  });

  it("calls the reopen and close-all handlers", async () => {
    const user = userEvent.setup();
    const onReopen = vi.fn();
    const onCloseAll = vi.fn();
    render(<Harness canReopen onReopen={onReopen} onCloseAll={onCloseAll} />);
    await openMenu(user);

    await user.click(screen.getByRole("button", { name: "重開剛關閉的" }));
    await user.click(screen.getByRole("button", { name: "全部關閉" }));

    expect(onReopen).toHaveBeenCalledTimes(1);
    expect(onCloseAll).toHaveBeenCalledTimes(1);
  });
});
