/**
 * Step two's settings panels (spec task-label-config 「每一種已選輸出類型各一個面板」;
 * ui-design §設定面板).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderSettings } from "../label-config.test-helper";

function triggers(): HTMLElement[] {
  return screen.getAllByTestId("output-accordion-toggle");
}

describe("LabelSettingsPanel", () => {
  it("[03-02-S70] has one panel per chosen output type, titled by number and name", () => {
    renderSettings({ keys: ["sequence_tagging", "single_label"] });

    expect(screen.getByRole("heading", { name: "標記設定" })).toBeInTheDocument();
    expect(triggers().map((trigger) => trigger.textContent)).toEqual([
      "11. 序列標註",
      "22. 單一標籤",
    ]);
    expect(screen.getByRole("button", { name: "1. 序列標註" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2. 單一標籤" })).toBeInTheDocument();
    // The prototype's .output-type-index-badge is a 20px circle.
    const badge = triggers()[0]?.querySelector("span");
    expect(badge?.className).toMatch(/(?:^|\s)size-5(?:\s|$)/);
  });

  it("opens every panel when two or fewer are chosen", () => {
    renderSettings({ keys: ["sequence_tagging", "single_label"] });

    expect(triggers().map((trigger) => trigger.getAttribute("aria-expanded"))).toEqual([
      "true",
      "true",
    ]);
  });

  it("[03-02-S71] opens only the first of three or more panels", () => {
    renderSettings({ keys: ["single_label", "single_dimension", "free_text"] });

    expect(triggers().map((trigger) => trigger.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    expect(screen.queryByRole("textbox", { name: "輸入區說明" })).toBeNull();
  });

  it("面板依第一步的勾選順序編號: numbers the panels in tick order", () => {
    renderSettings({ keys: ["free_text", "sequence_tagging"] });

    expect(screen.getByRole("button", { name: "1. 自由文字" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2. 序列標註" })).toBeInTheDocument();
  });

  it("面板標題可以用鍵盤開合: Enter on a panel title closes and opens only that panel", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["sequence_tagging", "single_label"] });
    const [first, second] = triggers();
    if (first === undefined || second === undefined) throw new Error("two panels expected");

    first.focus();
    await user.keyboard("{Enter}");
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(first).toHaveAttribute("aria-expanded", "true");
  });

  it("關係識別標示依賴實體辨識: the relation panel says it depends on entity recognition", () => {
    renderSettings({ keys: ["entity_recognition", "relation_identification"] });

    const relation = screen.getByRole("button", { name: /2\. 關係識別/ });
    expect(within(relation).getByText("依賴：實體辨識")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1\. 實體辨識/ })).not.toHaveTextContent("依賴");
  });

  it("has no dependency line for relation identification alone", () => {
    renderSettings({ keys: ["relation_identification"] });

    expect(screen.queryByText(/依賴：/)).toBeNull();
  });

  it("titles the panel as the preview beside it: 13px semibold, 6px above the settings", () => {
    renderSettings({ keys: ["single_label"] });

    const title = screen.getByRole("heading", { level: 3, name: "標記設定" });
    expect(title).toHaveClass(
      "text-(length:--text-meta)",
      "leading-(--leading-body-zh)",
      "font-semibold",
      "text-foreground",
    );
    expect(title.parentElement).toHaveClass("flex", "flex-col", "gap-1.5");
    expect(title.nextElementSibling).toHaveClass("flex", "flex-col", "gap-(--space-md)");
  });
});
