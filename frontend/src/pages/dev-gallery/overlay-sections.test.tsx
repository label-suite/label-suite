/**
 * The gallery's Popover and Toast sections (workspace-tabs task 1.2;
 * component-gallery「新原語各有一個區塊」, 「每個宣告的 variant 都在頁面上」):
 * a button that opens a sample popover, and one trigger per Toast variant
 * that shows a real toast, one at a time.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { toastVariantValues } from "@/components/ui/toast";

import { renderGallery } from "./render-gallery.test-helper";

function toastsOnPage(): HTMLElement[] {
  return within(screen.getByRole("region", { name: "通知（F8）" })).queryAllByRole("listitem");
}

describe("gallery Popover section", () => {
  it("opens a popover beside its button, and Esc gives focus back", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Popover" });
    const open = within(section).getByRole("button", { name: "開啟浮層" });
    expect(section.querySelector(`[data-gallery-item="popover:sample:basic"]`)).not.toBeNull();

    await user.click(open);
    const popover = screen.getByRole("dialog", { name: "浮層標題" });
    expect(popover).toHaveAttribute("data-slot", "popover-content");
    expect(popover).toHaveTextContent("錨定在開啟按鈕旁");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(open).toHaveFocus();
  });
});

describe("gallery Toast section", () => {
  it("shows variant × 4 and one trigger per variant, named by the value", () => {
    renderGallery();
    const section = screen.getByRole("region", { name: "Toast" });

    expect(within(section).getByText("variant × 4")).toBeVisible();
    for (const variant of toastVariantValues) {
      const trigger = within(section).getByRole("button", { name: variant });
      expect(trigger).toHaveAttribute("data-gallery-item", `toast:variant:${variant}`);
      expect(trigger).toHaveTextContent(new RegExp(`^${variant}$`));
    }
    expect(toastsOnPage()).toEqual([]);
  });

  it("leaves exactly one warning toast after pressing info then warning", () => {
    renderGallery();
    const section = screen.getByRole("region", { name: "Toast" });

    fireEvent.click(within(section).getByRole("button", { name: "info" }));
    fireEvent.click(within(section).getByRole("button", { name: "warning" }));

    const toasts = toastsOnPage();
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveAttribute("data-variant", "warning");
    expect(toasts[0]).toHaveTextContent("warning：請留意");
  });

  it("closes the toast with its 關閉通知 button", () => {
    renderGallery();

    fireEvent.click(screen.getByRole("button", { name: "error" }));
    expect(toastsOnPage()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "關閉通知" }));

    expect(toastsOnPage()).toEqual([]);
  });
});
