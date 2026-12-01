/**
 * The preferences section (spec account-profile 「偏好設定選外觀模式」;
 * profile-settings task 10.2). It reads and writes lib/theme, the same
 * preference as the sidebar's theme switch. The operating system's colour
 * scheme is a stand-in installed before the theme module first watches it.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeToggle } from "@/components/theme-toggle";
import { THEME_STORAGE_KEY, applyTheme } from "@/lib/theme";

import { AppearanceSection } from "./appearance-section";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The stand-in operating system: whether it prefers dark, and who listens. */
const system = {
  dark: false,
  listeners: new Set<() => void>(),
  /** Changes the system scheme and fires `change` like a browser would. */
  set(dark: boolean) {
    this.dark = dark;
    for (const listener of this.listeners) listener();
  },
};

// jsdom has no matchMedia. Installed once for the file: lib/theme starts
// watching the system scheme the first time a component subscribes.
vi.stubGlobal("matchMedia", (query: string) => ({
  get matches() {
    return query === DARK_QUERY && system.dark;
  },
  media: query,
  addEventListener: (_type: string, listener: () => void) => {
    system.listeners.add(listener);
  },
  removeEventListener: (_type: string, listener: () => void) => {
    system.listeners.delete(listener);
  },
}));

/** The three choices, by name. */
function choice(name: "跟隨系統" | "淺色" | "深色"): HTMLElement {
  return within(screen.getByRole("group", { name: "外觀" })).getByRole("button", { name });
}

function dataTheme(): string | null {
  return document.documentElement.getAttribute("data-theme");
}

beforeEach(() => {
  system.dark = false;
  window.localStorage.removeItem(THEME_STORAGE_KEY);
  applyTheme();
});

afterEach(() => {
  window.localStorage.removeItem(THEME_STORAGE_KEY);
  document.documentElement.removeAttribute("data-theme");
});

describe("偏好設定選外觀模式", () => {
  it("offers 跟隨系統, 淺色 and 深色 in that order, in a group named 外觀", () => {
    render(<AppearanceSection />);

    const group = screen.getByRole("group", { name: "外觀" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["跟隨系統", "淺色", "深色"]);
    expect(screen.getByRole("region", { name: "偏好設定" })).toHaveTextContent("調整介面外觀");
  });

  it("[01-04-S46] 選外觀模式立刻生效: 深色 applies at once and is the pressed one", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    applyTheme();
    render(<AppearanceSection />);
    expect(choice("淺色")).toHaveAttribute("aria-pressed", "true");

    await user.click(choice("深色"));

    expect(dataTheme()).toBe("dark");
    expect(choice("深色")).toHaveAttribute("aria-pressed", "true");
    expect(choice("淺色")).toHaveAttribute("aria-pressed", "false");
    expect(choice("跟隨系統")).toHaveAttribute("aria-pressed", "false");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  it("[01-04-S48] 外觀模式換裝置要重選: a browser with no preference selects 跟隨系統", () => {
    render(<AppearanceSection />);

    expect(choice("跟隨系統")).toHaveAttribute("aria-pressed", "true");
    expect(choice("深色")).toHaveAttribute("aria-pressed", "false");
    expect(dataTheme()).toBe("light");
  });

  it("[01-04-S61] 跟隨系統依作業系統呈現: dark with the system, light again without a reload", async () => {
    const user = userEvent.setup();
    system.dark = true;
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    applyTheme();
    render(<AppearanceSection />);

    await user.click(choice("跟隨系統"));
    expect(dataTheme()).toBe("dark");

    act(() => {
      system.set(false);
    });
    expect(dataTheme()).toBe("light");
    expect(choice("跟隨系統")).toHaveAttribute("aria-pressed", "true");
  });

  it("follows the sidebar's theme switch: the shared preference moves the selection", async () => {
    const user = userEvent.setup();
    render(
      <>
        <ThemeToggle />
        <AppearanceSection />
      </>,
    );
    expect(choice("跟隨系統")).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "切換為深色模式" }));

    expect(choice("深色")).toHaveAttribute("aria-pressed", "true");
    expect(choice("跟隨系統")).toHaveAttribute("aria-pressed", "false");
  });
});
