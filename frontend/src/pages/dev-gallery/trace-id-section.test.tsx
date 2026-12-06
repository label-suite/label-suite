/**
 * The gallery's 追蹤碼 section (component-gallery ADDED
 * 「展示頁展示追蹤碼那一行的樣本」; error-trace-id design D10, ui-design
 * §元件樹 › 元件展示頁): the shared TraceIdLine in the four error
 * presentations plus a 64-character id, with fixed sample text, and no focus
 * taken on arrival.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { renderGallery } from "./render-gallery.test-helper";
import { traceIdLongSample, traceIdSampleValues } from "./variant-catalog";

function section(): HTMLElement {
  return screen.getByRole("region", { name: "追蹤碼" });
}

function sample(context: string): HTMLElement {
  const item = section().querySelector<HTMLElement>(
    `[data-gallery-item="trace-id-line:context:${context}"]`,
  );
  if (item === null) throw new Error(`no trace-id-line sample for context ${context}`);
  return item;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("gallery 追蹤碼 section", () => {
  it("區塊展示五個追蹤碼樣本: banner, block, field, toast and longId, in order", () => {
    renderGallery();

    const contexts = Array.from(section().querySelectorAll("[data-gallery-item]"), (item) =>
      item.getAttribute("data-gallery-item"),
    );
    expect(contexts).toEqual(traceIdSampleValues.map((value) => `trace-id-line:context:${value}`));
    expect(traceIdSampleValues).toEqual(["banner", "block", "field", "toast", "longId"]);
    expect(within(section()).getByText("樣本 × 5")).toBeVisible();
    for (const context of ["banner", "block", "field", "longId"]) {
      const item = sample(context);
      expect(within(item).getByText(/^追蹤碼：/)).toBeInTheDocument();
      expect(within(item).getByRole("button", { name: "複製追蹤碼" })).toBeInTheDocument();
    }
    expect(within(sample("block")).getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(sample("longId")).toHaveTextContent(`追蹤碼：${traceIdLongSample}`);
    expect(traceIdLongSample).toHaveLength(64);
  });

  it("錯誤提示樣本按下開啟鈕才出現: an error toast whose last row is the trace id line", async () => {
    const user = userEvent.setup();
    renderGallery();
    expect(within(sample("toast")).queryByText(/^追蹤碼：/)).toBeNull();

    await user.click(within(sample("toast")).getByRole("button"));

    const toast = document.querySelector<HTMLElement>('[data-slot="toast"][data-variant="error"]');
    expect(toast).not.toBeNull();
    if (toast === null) return;
    const trace = toast.querySelector<HTMLElement>('[data-slot="toast-trace"]');
    expect(trace).not.toBeNull();
    expect(trace).toHaveTextContent(/^追蹤碼：/);
    expect(within(toast).getByRole("button", { name: "複製追蹤碼" })).toBeInTheDocument();
  });

  it("開啟展示頁不搶焦點到追蹤碼樣本", () => {
    window.history.replaceState(null, "", "/dev/gallery#trace-id");
    renderGallery();

    for (const button of within(section()).getAllByRole("button")) {
      expect(button).not.toHaveFocus();
    }
  });
});
