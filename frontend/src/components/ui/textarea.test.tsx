/**
 * The Textarea primitive (design/system input.md `.input-textarea`;
 * task-new-output-settings ui-design §共用層異動): the multi-line form of
 * Input, labelled by a Label, with Input's outline, focus and error looks.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Label } from "./label";
import { Textarea } from "./textarea";

function hasClass(element: HTMLElement, name: string): boolean {
  return element.className.split(/\s+/).includes(name);
}

describe("Textarea", () => {
  it("is a native multi-line field that its Label names", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Label htmlFor="answer">Answer</Label>
        <Textarea id="answer" placeholder="Type here" />
      </>,
    );

    const field = screen.getByRole("textbox", { name: "Answer" });
    expect(field.tagName).toBe("TEXTAREA");
    await user.type(field, "line one{Enter}line two");
    expect(field).toHaveValue("line one\nline two");
  });

  it("draws Input's control outline and primary focus, and resizes only vertically", () => {
    render(<Textarea aria-label="Answer" />);
    const field = screen.getByRole("textbox", { name: "Answer" });

    expect(hasClass(field, "border-input")).toBe(true);
    expect(hasClass(field, "bg-card")).toBe(true);
    expect(hasClass(field, "focus-visible:border-ring")).toBe(true);
    expect(hasClass(field, "resize-y")).toBe(true);
    expect(hasClass(field, "min-h-25")).toBe(true);
  });

  it("switches to the error outline when aria-invalid is set", () => {
    render(<Textarea aria-label="Answer" aria-invalid="true" aria-describedby="answer-error" />);
    const field = screen.getByRole("textbox", { name: "Answer" });

    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAttribute("aria-describedby", "answer-error");
    expect(hasClass(field, "aria-invalid:border-error")).toBe(true);
  });

  it("passes maxLength through as given", () => {
    render(<Textarea aria-label="Answer" maxLength={512} />);

    expect(screen.getByRole("textbox", { name: "Answer" })).toHaveAttribute("maxlength", "512");
  });

  it("is greyed out and skipped when disabled", () => {
    render(<Textarea aria-label="Answer" disabled />);
    const field = screen.getByRole("textbox", { name: "Answer" });

    expect(field).toBeDisabled();
    expect(hasClass(field, "disabled:bg-control-disabled")).toBe(true);
  });
});
