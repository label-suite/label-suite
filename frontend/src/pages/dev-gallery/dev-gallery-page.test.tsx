/**
 * The gallery's Alert samples are static examples, not messages: they must not
 * be live regions, or a screen reader would announce all four on page load.
 * The gallery's language, and its appearance switch, which is the shared one
 * and writes the shared preference (component-gallery, clarification Q5).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { alertVariantValues } from "@/components/ui/alert";
import { statusPillToneValues } from "@/components/ui/status-pill";
import { LANGUAGE_STORAGE_KEY, i18n, readStoredLanguage } from "@/lib/i18n";
import { THEME_STORAGE_KEY, initTheme, setThemeChoice } from "@/lib/theme";

import { renderGallery } from "./render-gallery.test-helper";
import { gallerySections } from "./variant-catalog";

describe("DevGalleryPage Alert samples", () => {
  it("shows every Alert sample as a note, with no live alert region on the page", () => {
    renderGallery();

    expect(screen.queryAllByRole("alert")).toEqual([]);
    const section = screen.getByRole("region", { name: "Alert" });
    expect(within(section).getAllByRole("note")).toHaveLength(alertVariantValues.length);
  });
});

describe("DevGalleryPage Empty samples (component-gallery, Empty 區塊有表格儲存格樣本)", () => {
  it("shows the panel, compact, cell and page samples in order; the cell has no dashed box or icon", () => {
    renderGallery();

    const states = screen.getByRole("region", { name: "Skeleton · Empty" });
    const samples = Array.from(
      states.querySelectorAll<HTMLElement>('[data-gallery-item^="empty:sample:"]'),
      (item) => item.dataset.galleryItem,
    );
    expect(samples).toEqual([
      "empty:sample:panel",
      "empty:sample:compact",
      "empty:sample:cell",
      "empty:sample:page",
    ]);

    const cell = states.querySelector<HTMLElement>('[data-gallery-item="empty:sample:cell"]');
    expect(cell).not.toBeNull();
    expect(cell).toHaveAttribute("data-variant", "cell");
    expect(cell).not.toHaveClass("border-dashed");
    expect(cell).toHaveClass("mx-auto", "max-w-[520px]");
    expect(cell?.querySelector("svg")).toBeNull();
    expect(within(states).getByText("篩選後沒有符合的資料")).toBeVisible();
  });
});

describe("DevGalleryPage Empty page sample (component-gallery, Empty 區塊有整頁樣本)", () => {
  it("has no frame, no icon and no title, only a centred description and one action", () => {
    renderGallery();

    const states = screen.getByRole("region", { name: "Skeleton · Empty" });
    const page = states.querySelector<HTMLElement>('[data-gallery-item="empty:sample:page"]');
    expect(page).not.toBeNull();
    expect(page).toHaveAttribute("data-variant", "page");
    expect(page).not.toHaveClass("border-dashed");
    expect(page).toHaveClass("text-center");
    expect(page?.querySelector("svg")).toBeNull();
    expect(page?.querySelectorAll("p")).toHaveLength(1);
    expect(within(page as HTMLElement).getByText("換個條件或清除篩選再試一次")).toBeVisible();
    expect(within(page as HTMLElement).getAllByRole("button")).toHaveLength(1);
  });
});

describe("DevGalleryPage Status Pill samples (component-gallery)", () => {
  it("Status Pill 區塊展示每一種色調: one item with its own word for every tone, and the count", () => {
    renderGallery();

    const section = screen.getByRole("region", { name: "Status Pill" });
    const pills = Array.from(
      section.querySelectorAll<HTMLElement>('[data-gallery-item^="status-pill:tone:"]'),
      (item) => item.textContent,
    );
    expect(pills).toEqual([...statusPillToneValues]);
    expect(
      within(section).getByText(`tone × ${String(statusPillToneValues.length)}`),
    ).toBeVisible();
  });
});

describe("DevGalleryPage interface language", () => {
  it("follows the remembered English and offers no language switch", async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    // What initI18n does at start-up with the remembered value.
    await i18n.changeLanguage(readStoredLanguage());

    renderGallery();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Component gallery");
    expect(screen.queryByRole("button", { name: /^(EN|ZH)$|language|語言/i })).toBeNull();
  });

  it("shows the Metric sample and the Skeleton names in English too", async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    await i18n.changeLanguage(readStoredLanguage());

    renderGallery();

    const metric = screen.getByRole("region", { name: "Metric" });
    expect(within(metric).getByText("Total users")).toBeInTheDocument();
    expect(within(metric).getByText("128 people")).toBeInTheDocument();
    const states = screen.getByRole("region", { name: "Skeleton · Empty" });
    expect(within(states).getByText("pulse")).toBeInTheDocument();
    expect(within(states).getByText("shimmer")).toBeInTheDocument();
  });
});

/** Every control on the page that switches the appearance. */
function themeControls(): HTMLElement[] {
  return screen.queryAllByRole("button", { name: /切換為(深|淺)色模式/ });
}

function dataTheme(): string | null {
  return document.documentElement.getAttribute("data-theme");
}

/** 離開展示頁不還原外觀 is in src/app/router.test.tsx: it needs the real route change. */
describe("DevGalleryPage appearance switch (component-gallery, clarification Q5)", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
  });

  it("元件展示頁切換淺色與深色: one shared switch in the title row, remembered", async () => {
    const user = userEvent.setup();
    setThemeChoice("light");
    renderGallery();
    const titleRow = screen.getByRole("heading", { level: 1 }).parentElement;
    expect(titleRow).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "切換為深色模式" }));

    expect(dataTheme()).toBe("dark");
    expect(themeControls()).toHaveLength(1);
    if (titleRow !== null) {
      expect(within(titleRow).getByRole("button", { name: "切換為淺色模式" })).toBe(
        themeControls()[0],
      );
    }
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  it("重新整理後沿用外觀偏好: dark again after a reload", async () => {
    const user = userEvent.setup();
    setThemeChoice("light");
    const first = renderGallery();
    await user.click(screen.getByRole("button", { name: "切換為深色模式" }));

    // Reload: the page goes away, the attribute starts empty, start-up applies the preference.
    first.unmount();
    document.documentElement.removeAttribute("data-theme");
    initTheme();
    renderGallery();

    expect(dataTheme()).toBe("dark");
    expect(screen.getByRole("button", { name: "切換為淺色模式" })).toBeInTheDocument();
  });

  it("鍵盤可以切換主題: Tab to the switch and press Space", async () => {
    const user = userEvent.setup();
    setThemeChoice("light");
    renderGallery();
    const toggle = screen.getByRole("button", { name: "切換為深色模式" });

    // The switch comes after the index, one link per section.
    const stops = gallerySections.length + 5;
    for (let step = 0; step < stops && document.activeElement !== toggle; step += 1) {
      await user.tab();
    }
    expect(toggle).toHaveFocus();
    await user.keyboard(" ");

    expect(dataTheme()).toBe("dark");
  });
});

describe("DevGalleryPage Chip and Progress samples (component-gallery, Chip 與 Progress 區塊)", () => {
  it("Chip 與 Progress 區塊: single then multiple chips, and one named progress bar", () => {
    renderGallery();

    const chip = screen.getByRole("region", { name: "Chip" });
    expect(within(chip).getByText("selection × 2")).toBeVisible();
    const samples = Array.from(
      chip.querySelectorAll<HTMLElement>("[data-gallery-item]"),
      (item) => item.dataset.galleryItem,
    );
    expect(samples).toEqual(["chip:selection:single", "chip:selection:multiple"]);
    const single = within(chip).getByRole("radiogroup");
    const multiple = within(chip).getByRole("group");
    expect(
      single.compareDocumentPosition(multiple) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(single).getAllByRole("radio").length).toBeGreaterThan(1);
    expect(within(multiple).getAllByRole("checkbox").length).toBeGreaterThan(1);

    const progress = screen.getByRole("region", { name: "Progress" });
    const bars = within(progress).getAllByRole("progressbar");
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAttribute("aria-valuenow");
    expect(bars[0]).toHaveAccessibleName();
  });
});
