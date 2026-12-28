/** The raw content that can be folded away (dialogue-answering ui-design §沒有設定對話串欄位). */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RawValue } from "./raw-value";

const RAW = '[\n  {\n    "say": "<img src=x onerror=alert(1)>",\n    "n": 4.10\n  }\n]';

describe("RawValue", () => {
  it("is open at first, shows the whole value letter by letter, and folds at its title", () => {
    render(<RawValue title="原始 JSON（尚未設定對話串欄位）" text={RAW} />);
    const content = screen.getByTestId("raw-value-content");
    const details = content.closest("details");
    expect(details).toHaveAttribute("open");
    expect(content.textContent).toBe(RAW);
    expect(content.querySelector("img")).toBeNull();
    expect(content).toHaveClass("font-mono", "whitespace-pre-wrap", "[overflow-wrap:anywhere]");

    const title = screen.getByText("原始 JSON（尚未設定對話串欄位）");
    expect(title.tagName).toBe("SUMMARY");
    fireEvent.click(title);
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(title);
    expect(details).toHaveAttribute("open");
  });

  it("can be selected and copied: nothing in it takes the mouse or the selection", () => {
    render(<RawValue title="原始" text={RAW} />);
    const content = screen.getByTestId("raw-value-content");
    expect(content.className).not.toMatch(/select-none|pointer-events-none/);
    expect(content.closest("[data-span-text]")).toBeNull();
    window.getSelection()?.selectAllChildren(content);
    fireEvent.mouseUp(content);
    expect(window.getSelection()?.toString()).toBe(RAW);
  });
});
