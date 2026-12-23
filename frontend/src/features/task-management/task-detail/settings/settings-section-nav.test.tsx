/**
 * The section navigation (ui-design §元件樹 SettingsSectionNav, §響應式與 a11y;
 * spec task-settings 「設定分頁以五個區塊的導覽一次顯示一個區塊」): five tabs in
 * a fixed order, roving tabindex, arrows with Home and End, the switch
 * announced, and focus kept on the navigation.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queueSectionAnnouncement, requestSettingsFocus, sectionNavId } from "./settings-focus";
import { SettingsSectionNav } from "./settings-section-nav";
import type { SettingsSection } from "./use-settings-section";

function renderNav(current: SettingsSection = "basic") {
  const onSelect = vi.fn<(section: SettingsSection) => void>();
  const view = render(<SettingsSectionNav current={current} onSelect={onSelect} />);
  /** Shows another section on the same navigation, as the settings tab does. */
  const show = (next: SettingsSection) => {
    view.rerender(<SettingsSectionNav current={next} onSelect={onSelect} />);
  };
  return { onSelect, show, user: userEvent.setup() };
}

function setNarrow(narrow: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: narrow ? query.includes("max-width") : query.includes("min-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

describe("SettingsSectionNav", () => {
  it("設定分頁列出五個區塊: five tabs in order, vertical, only the current one tabbable", () => {
    renderNav("labeling");

    const list = screen.getByRole("tablist", { name: "設定區塊" });
    expect(list).toHaveAttribute("aria-orientation", "vertical");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "基本資料",
      "標記設定",
      "標記說明",
      "抽樣設定",
      "審核設定",
    ]);
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual(["-1", "0", "-1", "-1", "-1"]);
    expect(screen.getByRole("tab", { name: "標記設定" })).toHaveAttribute("aria-selected", "true");
  });

  it("selects a section on click", async () => {
    const { onSelect, user } = renderNav();

    await user.click(screen.getByRole("tab", { name: "抽樣設定" }));

    expect(onSelect).toHaveBeenCalledWith("sampling");
  });

  it("導覽可以用鍵盤: down, End and Home select the next, the last and the first", async () => {
    const { onSelect, user } = renderNav("labeling");
    screen.getByRole("tab", { name: "標記設定" }).focus();

    await user.keyboard("{ArrowDown}");
    await user.keyboard("{End}");
    await user.keyboard("{Home}");
    await user.keyboard("{ArrowUp}");

    expect(onSelect.mock.calls.map(([section]) => section)).toEqual([
      "guideline",
      "review",
      "basic",
      "basic",
    ]);
  });

  it("wraps from the first to the last and does nothing for the current one", async () => {
    const { onSelect, user } = renderNav("basic");
    screen.getByRole("tab", { name: "基本資料" }).focus();

    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Home}");
    await user.keyboard("{Enter}");

    expect(onSelect.mock.calls.map(([section]) => section)).toEqual(["review"]);
  });

  it("窄螢幕的導覽改到上方: horizontal, with left and right", async () => {
    setNarrow(true);
    const { onSelect, user } = renderNav("labeling");
    screen.getByRole("tab", { name: "標記設定" }).focus();

    await user.keyboard("{ArrowRight}");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowLeft}");

    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "horizontal");
    expect(onSelect.mock.calls.map(([section]) => section)).toEqual(["guideline", "basic"]);
  });

  it("切換區塊會播報: the queued switch is announced once it is shown, focus on the tab", () => {
    const { show } = renderNav("basic");
    act(() => {
      queueSectionAnnouncement("labeling");
      requestSettingsFocus(sectionNavId("labeling"));
    });

    show("labeling");

    expect(screen.getByRole("status")).toHaveTextContent("已切換到標記設定");
    expect(screen.getByRole("tab", { name: "標記設定" })).toHaveFocus();
  });

  it("falls silent when the section changes without a switch, so the next switch back is heard", () => {
    const { show } = renderNav("basic");
    queueSectionAnnouncement("labeling");
    show("labeling");

    show("basic");
    expect(screen.getByRole("status")).toHaveTextContent("");

    queueSectionAnnouncement("labeling");
    show("labeling");
    expect(screen.getByRole("status")).toHaveTextContent("已切換到標記設定");
  });

  it("announces nothing on a plain arrival", () => {
    renderNav("basic");

    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});
