/** A dialog's multi-line field (ui-design §元件樹 DialogTextField). */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DialogTextField, type DialogTextFieldProps } from "./dialog-text-field";

function renderField(props: Partial<DialogTextFieldProps> = {}) {
  const onChange = vi.fn();
  render(
    <DialogTextField
      id="sample-field"
      label="退回原因（選填）"
      value="原本的字"
      error={null}
      errorTestId="sample-error"
      readOnly={false}
      onChange={onChange}
      {...props}
    />,
  );
  return onChange;
}

const field = () => screen.getByRole("textbox", { name: /退回原因/ });

describe("DialogTextField", () => {
  it("is optional unless told otherwise: no star and no aria-required", () => {
    renderField();

    expect(screen.queryByText("*")).toBeNull();
    expect(field()).not.toHaveAttribute("aria-required");
    expect(field()).not.toHaveAttribute("aria-invalid");
    expect(field()).not.toHaveAccessibleDescription();
  });

  it("a required one has a star that is not read, and says so to assistive technology", () => {
    renderField({ required: true });

    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
    expect(field()).toHaveAttribute("aria-required", "true");
  });

  it("is described by its error", () => {
    renderField({ error: "太長了" });

    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAccessibleDescription("太長了");
    expect(screen.getByTestId("sample-error")).toHaveTextContent("太長了");
  });

  it("hands on what is typed, and nothing while read-only", async () => {
    const onChange = renderField();
    await userEvent.setup().type(field(), "！");
    expect(onChange).toHaveBeenLastCalledWith("原本的字！");
  });

  it("keeps its text but takes no typing while read-only", async () => {
    const onChange = renderField({ readOnly: true });

    await userEvent.setup().type(field(), "！");

    expect(field()).toHaveValue("原本的字");
    expect(onChange).not.toHaveBeenCalled();
  });
});
