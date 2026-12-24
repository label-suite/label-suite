/**
 * A disabled sidebar item (sidebar-task-role-disable design D5; ui-design
 * §元件樹 DisabledNavItem, §無障礙; spec app-shell-sidebar「停用導覽項在滑鼠移上
 * 與鍵盤聚焦時說明怎樣才能用」「較窄的螢幕點停用導覽項顯示說明」). It is not a
 * router link: it can be focused, it says it is disabled and how to get in,
 * once, and Enter, Space and clicks do nothing. The hint bubble shows on hover
 * and focus on a desktop, and on a tap on a phone for four seconds.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { DisabledNavItem } from "./disabled-nav-item";
import type { ShellNavItem, ShellViewport } from "./types";

const ANNOTATION_HINT =
  "你還沒有參與任何任務。被加入任務擔任標記員、審核員或專案負責人之後，就能使用標記作業。";
const DATASET_HINT = "資料集分析只開放給專案負責人。你成為任一個任務的專案負責人之後，就能使用。";

const ANNOTATION: ShellNavItem = {
  key: "annotation",
  labelKey: "nav.annotation",
  href: "/annotation/annotation-list?entry=nav",
  current: false,
  disabled: { hintKey: "navHint.annotation" },
};

const DATASET: ShellNavItem = {
  key: "datasetAnalysis",
  labelKey: "nav.datasetAnalysis",
  href: "/dataset/dataset-analysis-list",
  current: false,
  disabled: { hintKey: "navHint.datasetAnalysis" },
};

/** Shows where the router is, so a test sees that nothing navigated. */
function Where() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname + location.search}</output>;
}

interface RenderOptions {
  /** Desktop sidebar or phone bottom bar. */
  viewport?: ShellViewport;
  /** The desktop sidebar is collapsed. */
  collapsed?: boolean;
}

function renderItems({ viewport = "desktop", collapsed = false }: RenderOptions = {}) {
  return render(
    <MemoryRouter initialEntries={["/dashboard/dashboard"]}>
      <button type="button">Before</button>
      <DisabledNavItem item={ANNOTATION} viewport={viewport} collapsed={collapsed} />
      <DisabledNavItem item={DATASET} viewport={viewport} collapsed={collapsed} />
      <p>Elsewhere</p>
      <Where />
    </MemoryRouter>,
  );
}

/** The visible bubble, which is hidden from assistive technology; null when none shows. */
function bubble(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
}

/**
 * The bubble once it shows. The pointer opens it from a timer, so a test must
 * wait for it; focus and a tap open it at once.
 */
async function bubbleOnHover(): Promise<HTMLElement> {
  return waitFor(() => {
    const shown = bubble();
    if (shown === null) throw new Error("the hint does not show yet");
    return shown;
  });
}

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => {
    await changeInterfaceLanguage("zh-TW");
  });
});

describe("DisabledNavItem on a desktop", () => {
  it("[07-01-S97] shows the hint to the item's right on hover, and hides it when the pointer leaves", async () => {
    const user = userEvent.setup();
    renderItems();
    const item = screen.getByRole("link", { name: "資料集分析" });

    await user.hover(item);

    const shown = await bubbleOnHover();
    expect(shown).toHaveTextContent(DATASET_HINT);
    expect(shown).toHaveAttribute("data-side", "right");
    expect(shown).toHaveAttribute("aria-hidden", "true");

    await user.unhover(item);

    expect(bubble()).toBeNull();
  });

  it("[07-01-S98] is focusable, named, disabled and described once, with no href and no title", async () => {
    const user = userEvent.setup();
    renderItems();

    await user.tab();
    await user.tab();

    const item = screen.getByRole("link", { name: "標記作業" });
    expect(item).toHaveFocus();
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).not.toHaveAttribute("href");
    expect(item).not.toHaveAttribute("title");
    expect(item).toHaveAccessibleDescription(ANNOTATION_HINT);
    expect(bubble()).toHaveTextContent(ANNOTATION_HINT);
    // The bubble's own copy is hidden, so the description is read once.
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(
      screen.getAllByText(ANNOTATION_HINT, {
        ignore: '[aria-hidden="true"], [aria-hidden="true"] *',
      }),
    ).toHaveLength(1);
  });

  it("[07-01-S98] does nothing on Enter, Space or a click: the address stays", async () => {
    const user = userEvent.setup();
    renderItems();
    const item = screen.getByRole("link", { name: "標記作業" });

    await user.click(item);
    item.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(screen.getByRole("status", { name: "location" })).toHaveTextContent(
      "/dashboard/dashboard",
    );
  });

  it("hides the bubble on Esc and keeps focus on the item", async () => {
    const user = userEvent.setup();
    renderItems();
    await user.tab();
    await user.tab();
    expect(bubble()).not.toBeNull();

    await user.keyboard("{Escape}");

    expect(bubble()).toBeNull();
    expect(screen.getByRole("link", { name: "標記作業" })).toHaveFocus();
  });

  it("英文介面的停用說明: the English hints, read in turn", async () => {
    const user = userEvent.setup();
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    renderItems();

    await user.tab();
    await user.tab();
    expect(screen.getByRole("link", { name: "Annotation" })).toHaveAccessibleDescription(
      "You aren't on any task yet. Once you're added to a task as an annotator, reviewer or project lead, you can use Annotation.",
    );
    await user.tab();
    expect(screen.getByRole("link", { name: "Dataset Analytics" })).toHaveAccessibleDescription(
      "Dataset analysis is only for project leads. You can use it once you lead a task.",
    );
    expect(bubble()).toHaveTextContent(
      "Dataset analysis is only for project leads. You can use it once you lead a task.",
    );
  });

  it("側欄收合時停用項仍有名稱與說明: only the icon shows, the name and hint stay", async () => {
    const user = userEvent.setup();
    renderItems({ collapsed: true });
    const item = screen.getByRole("link", { name: "資料集分析" });

    expect(item.querySelector("svg")).not.toBeNull();
    expect(item).toHaveAccessibleDescription(DATASET_HINT);

    await user.hover(item);

    const shown = await bubbleOnHover();
    expect(shown).toHaveTextContent(DATASET_HINT);
    expect(shown).toHaveAttribute("data-side", "right");
  });

  it("fades only its icon and text, so the focus ring stays clear, and shows no hover fill", () => {
    renderItems();
    const item = screen.getByRole("link", { name: "標記作業" });

    expect(item.className).toMatch(/(?:^|\s)cursor-not-allowed(?:\s|$)/);
    expect(item.className).not.toMatch(/(?:^|\s)hover:bg-surface-subtle(?:\s|$)/);
    expect(item.className).not.toMatch(/(?:^|\s)opacity-40(?:\s|$)/);
    expect(item.querySelector("svg")?.getAttribute("class")).toMatch(/(?:^|\s)opacity-40(?:\s|$)/);
  });
});

describe("DisabledNavItem on a phone (07-01 Q33)", () => {
  it("[07-01-S103] shows the hint above the item on a tap, keeps the address, and hides it after 4 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderItems({ viewport: "mobile" });
    const item = screen.getByRole("link", { name: "資料集分析" });

    await user.click(item);

    expect(bubble()).toHaveTextContent(DATASET_HINT);
    expect(bubble()).toHaveAttribute("data-side", "top");
    // Kept 16px inside the window on both sides, at most min(280px, 100vw - 32px) wide.
    expect(bubble()?.className).toContain("max-w-[min(280px,calc(100vw-32px))]");
    expect(screen.getByRole("status", { name: "location" })).toHaveTextContent(
      "/dashboard/dashboard",
    );

    act(() => {
      vi.advanceTimersByTime(3900);
    });
    expect(bubble()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(bubble()).toBeNull();
  });

  it("較窄的螢幕點別處收起說明: a tap elsewhere hides it at once", async () => {
    const user = userEvent.setup();
    renderItems({ viewport: "mobile" });

    await user.click(screen.getByRole("link", { name: "資料集分析" }));
    expect(bubble()).not.toBeNull();

    await user.click(screen.getByText("Elsewhere"));

    expect(bubble()).toBeNull();
    expect(screen.getByRole("status", { name: "location" })).toHaveTextContent(
      "/dashboard/dashboard",
    );
  });

  it("hides it on Esc", async () => {
    const user = userEvent.setup();
    renderItems({ viewport: "mobile" });
    await user.click(screen.getByRole("link", { name: "資料集分析" }));
    expect(bubble()).not.toBeNull();

    await user.keyboard("{Escape}");

    expect(bubble()).toBeNull();
  });

  it("hides it when the window is resized or scrolled", async () => {
    const user = userEvent.setup();
    renderItems({ viewport: "mobile" });
    await user.click(screen.getByRole("link", { name: "資料集分析" }));
    expect(bubble()).not.toBeNull();

    fireEvent(window, new Event("resize"));
    expect(bubble()).toBeNull();

    await user.click(screen.getByRole("link", { name: "資料集分析" }));
    expect(bubble()).not.toBeNull();
    fireEvent.scroll(document);
    expect(bubble()).toBeNull();
  });

  it("names the item with the plain label while showing the phone label", () => {
    renderItems({ viewport: "mobile" });

    expect(screen.getByRole("link", { name: "資料集分析" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
