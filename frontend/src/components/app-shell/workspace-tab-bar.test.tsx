/**
 * The workspace tab strip (workspace-tabs task 3.1; design D5; specs
 * workspace-tabs 「鍵盤與只讀文字走得到頁籤列與總覽選單」, the chip scenarios
 * and 「名稱太長時截斷」): a named tablist whose tabs and close buttons are
 * siblings, one roving tab in the Tab order, arrows that move focus without
 * switching, and chips coloured only by their declared tone.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ShellChipTone, ShellWorkspaceTab } from "./types";
import { WorkspaceTabBar, type WorkspaceTabBarProps } from "./workspace-tab-bar";

function plain(id: string, name: string): ShellWorkspaceTab {
  return { id, title: name, chip: null, name, iconNavKey: "dashboard" };
}

function chipped(id: string, chip: string, name: string, tone: ShellChipTone = "neutral") {
  return {
    id,
    title: `${chip} ${name}`,
    chip: { text: chip, tone },
    name,
    iconNavKey: "taskManagement" as const,
  };
}

const ABC = [plain("A", "頁面 A"), plain("B", "頁面 B"), plain("C", "頁面 C")];

function renderBar(overrides: Partial<WorkspaceTabBarProps> = {}) {
  const props: WorkspaceTabBarProps = {
    tabs: ABC,
    activeId: "A",
    onActivate: vi.fn(),
    onClose: vi.fn(),
    overviewTrigger: <button type="button">overview</button>,
    ...overrides,
  };
  render(<WorkspaceTabBar {...props} />);
  return props;
}

function tabNamed(name: string): HTMLElement {
  return screen.getByRole("tab", { name });
}

describe("WorkspaceTabBar", () => {
  it("[07-02-S73] 只讀文字也看得出作用中的頁籤: a named tablist with only the active tab selected", () => {
    renderBar({ activeId: "B" });

    const list = screen.getByRole("tablist", { name: "工作頁籤" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs.map((each) => each.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    expect(tabs[1]).toHaveAttribute("aria-controls", "workspace-tab-panel");
    expect(tabs[1]).toHaveAttribute("id", "workspace-tab-B");
    expect(screen.getByTestId("workspace-tab-bar")).toBeInTheDocument();
    expect(screen.getAllByTestId("workspace-tab")).toHaveLength(3);
  });

  it("keeps the overview trigger outside the tablist", () => {
    renderBar();

    const list = screen.getByRole("tablist", { name: "工作頁籤" });
    expect(within(list).queryByRole("button", { name: "overview" })).toBeNull();
    expect(screen.getByRole("button", { name: "overview" })).toBeInTheDocument();
  });

  it("puts only the roving tab and its close button in the Tab order", () => {
    renderBar({ activeId: "B" });

    expect(ABC.map((each) => tabNamed(each.title).tabIndex)).toEqual([-1, 0, -1]);
    expect(
      ABC.map((each) => screen.getByRole("button", { name: `關閉 ${each.title}` }).tabIndex),
    ).toEqual([-1, 0, -1]);
  });

  it("[07-02-S70] 方向鍵移焦點但不切換, wrapping at the ends", async () => {
    const user = userEvent.setup();
    const props = renderBar();
    tabNamed("頁面 A").focus();

    await user.keyboard("{ArrowRight}");
    expect(tabNamed("頁面 B")).toHaveFocus();
    expect(tabNamed("頁面 B").tabIndex).toBe(0);
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(tabNamed("頁面 A")).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(tabNamed("頁面 C")).toHaveFocus();
    expect(props.onActivate).not.toHaveBeenCalled();
  });

  it("[07-02-S71] 頁籤上按 Enter 才切換 (and Space does too)", async () => {
    const user = userEvent.setup();
    const props = renderBar();
    tabNamed("頁面 A").focus();

    await user.keyboard("{ArrowRight}{Enter}");
    expect(props.onActivate).toHaveBeenCalledWith("B");
    await user.keyboard("{ArrowRight} ");
    expect(props.onActivate).toHaveBeenLastCalledWith("C");
  });

  it("switches on a click", async () => {
    const user = userEvent.setup();
    const props = renderBar();

    await user.click(tabNamed("頁面 C"));

    expect(props.onActivate).toHaveBeenCalledWith("C");
  });

  it("[07-02-S72] 關閉按鈕有看得懂的名稱: 關閉 plus the plain-text title", () => {
    renderBar({ tabs: [chipped("D", "試標 R1", "新聞情緒標記", "warning")], activeId: "D" });

    expect(screen.getByRole("button", { name: "關閉 試標 R1 新聞情緒標記" })).toBeInTheDocument();
    expect(tabNamed("試標 R1 新聞情緒標記")).toBeInTheDocument();
  });

  it("reports whether a close came from the focused close button", async () => {
    const user = userEvent.setup();
    const props = renderBar();

    await user.click(screen.getByRole("button", { name: "關閉 頁面 C" }));
    expect(props.onClose).toHaveBeenLastCalledWith("C", {
      closeButtonFocused: false,
      source: "tab",
    });

    tabNamed("頁面 A").focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "關閉 頁面 A" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(props.onClose).toHaveBeenLastCalledWith("A", {
      closeButtonFocused: true,
      source: "tab",
    });
  });

  it("名稱太長時截斷: the name truncates, the hover title is the whole plain text", () => {
    const long = "長".repeat(120);
    renderBar({ tabs: [chipped("D", "詳情", long)], activeId: "D" });

    const tab = tabNamed(`詳情 ${long}`);
    expect(tab).toHaveAttribute("title", `詳情 ${long}`);
    expect(within(tab).getByText(long)).toHaveClass("truncate");
  });

  it.each([
    ["neutral", ["bg-muted", "text-muted-foreground"]],
    ["warning", ["bg-warning-bg", "text-warning"]],
    ["primary", ["bg-accent", "text-accent-foreground"]],
    ["info", ["bg-info-bg", "text-info"]],
  ] as const)("colours a %s chip from its tone only", (tone, classes) => {
    renderBar({ tabs: [chipped("D", "標記", "新聞情緒標記", tone)], activeId: "D" });

    const chip = within(tabNamed("標記 新聞情緒標記")).getByText("標記");
    expect(chip).toHaveAttribute("data-tone", tone);
    for (const name of classes) expect(chip).toHaveClass(name);
  });

  it("changes a chip's colour when only its tone changes", () => {
    renderBar({
      tabs: [chipped("D", "標記", "甲", "neutral"), chipped("E", "標記", "乙", "info")],
      activeId: "D",
    });

    expect(within(tabNamed("標記 甲")).getByText("標記")).toHaveClass("bg-muted");
    expect(within(tabNamed("標記 乙")).getByText("標記")).toHaveClass("bg-info-bg");
  });

  it.each([
    [
      "試標與正式的小標籤分得開",
      [chipped("1", "試標 R1", "新聞情緒標記"), chipped("2", "正式", "新聞情緒標記")],
    ],
    [
      "同種類不同任務分得開",
      [chipped("1", "標記", "新聞情緒標記"), chipped("2", "標記", "客服意圖分類")],
    ],
    [
      "同任務的標記與審核分得開",
      [chipped("1", "標記", "新聞情緒標記"), chipped("2", "審核", "新聞情緒標記")],
    ],
    [
      "同任務的例外處置小標籤分得開",
      [chipped("1", "審核", "新聞情緒標記"), chipped("2", "例外處置", "新聞情緒標記")],
    ],
    ["任務詳情沒有階段時的小標籤", [chipped("1", "詳情", "新聞情緒標記")]],
    ["資料集分析的小標籤", [chipped("1", "分析", "新聞情緒標記"), plain("2", "資料集分析列表")]],
  ])("%s: each tab shows its chip and its name", (_label, tabs) => {
    renderBar({ tabs, activeId: "1" });

    for (const each of tabs) {
      const tab = tabNamed(each.title);
      if (each.chip === null) {
        expect(tab.querySelector("[data-tone]")).toBeNull();
      } else {
        expect(within(tab).getByText(each.chip.text)).toHaveAttribute("data-tone");
      }
      expect(within(tab).getByText(each.name)).toBeInTheDocument();
    }
  });

  it("儀表板的頁籤沒有小標籤", () => {
    renderBar({ tabs: [plain("D", "儀表板")], activeId: "D" });

    expect(tabNamed("儀表板").querySelector("[data-tone]")).toBeNull();
  });

  it("作用中頁籤不在可見範圍時只捲頁籤條: scrolls the strip, never the window", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    const bar = (activeId: string) => (
      <WorkspaceTabBar
        tabs={ABC}
        activeId={activeId}
        onActivate={vi.fn()}
        onClose={vi.fn()}
        overviewTrigger={null}
      />
    );
    const { rerender } = render(bar("A"));
    const strip = screen.getByTestId("workspace-tab-strip");
    const item = tabNamed("頁面 C").parentElement;
    if (item === null) throw new Error("the tab has its wrapper");
    strip.scrollLeft = 0;
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 30));
    vi.spyOn(item, "getBoundingClientRect").mockReturnValue(new DOMRect(400, 0, 120, 30));

    rerender(bar("C"));

    expect(strip.scrollLeft).toBe(220);
    expect(scrollTo).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("says 沒有開啟的頁籤 instead of a tablist when no tab is open, keeping the trigger", () => {
    renderBar({ tabs: [], activeId: null });

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByText("沒有開啟的頁籤")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "overview" })).toBeInTheDocument();
  });
});
