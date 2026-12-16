/**
 * A guideline group's upload area (ui-design §元件樹 GuidelineDropZone, §響應式
 * 與 a11y): files dropped or chosen are handed up in order, and nothing is
 * taken while a creation is being sent.
 */
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GuidelineDropZone } from "./guideline-drop-zone";

function zone(): HTMLElement {
  return screen.getByRole("button", { name: "提供給標記員：上傳檔案" });
}

/** Drops `files` on the area. */
function drop(files: File[]): void {
  const event = createEvent.drop(zone());
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  fireEvent(zone(), event);
}

describe("GuidelineDropZone", () => {
  it("shows the dragging look while files are over it and hands the dropped files up in order", () => {
    const onFiles = vi.fn();
    render(<GuidelineDropZone groupTitle="提供給標記員" onFiles={onFiles} disabled={false} />);
    const a = new File(["a"], "a.pdf");
    const b = new File(["b"], "b.md");

    fireEvent.dragOver(zone());
    expect(zone()).toHaveAttribute("data-dragging", "true");
    fireEvent.dragLeave(zone());
    expect(zone()).not.toHaveAttribute("data-dragging");
    fireEvent.dragOver(zone());
    drop([a, b]);

    expect(onFiles).toHaveBeenCalledWith([a, b]);
    expect(zone()).not.toHaveAttribute("data-dragging");
  });

  it("takes nothing while a creation is being sent: no drop, no picker, no dragging look", async () => {
    const onFiles = vi.fn();
    render(<GuidelineDropZone groupTitle="提供給標記員" onFiles={onFiles} disabled />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    const pick = vi.spyOn(input, "click");

    fireEvent.dragOver(zone());
    drop([new File(["a"], "a.pdf")]);
    await userEvent.click(zone());

    expect(zone()).toHaveAttribute("aria-disabled", "true");
    expect(zone()).not.toHaveAttribute("data-dragging");
    expect(pick).not.toHaveBeenCalled();
    expect(onFiles).not.toHaveBeenCalled();
  });

  it("hands up nothing when the picker closes without a file", () => {
    const onFiles = vi.fn();
    render(<GuidelineDropZone groupTitle="提供給標記員" onFiles={onFiles} disabled={false} />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");

    fireEvent.change(input, { target: { files: [] } });

    expect(onFiles).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("accept", ".pdf,.png,.jpg,.jpeg,.webp,.md,.markdown");
  });
});
