/**
 * A field's own message (design/system Input `.field-error`), shared by the
 * sign-in and register forms (self-register ui-design §元件樹, F5).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FieldError } from "./field-error";

describe("FieldError", () => {
  it("renders nothing while hidden", () => {
    const { container } = render(
      <FieldError id="name-error" testId="name-error" show={false}>
        請輸入姓名
      </FieldError>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("shows the message with the id a field points at and the prototype's test id", () => {
    render(
      <>
        <input aria-label="姓名" aria-describedby="name-error" aria-invalid="true" />
        <FieldError id="name-error" testId="name-error" show>
          請輸入姓名
        </FieldError>
      </>,
    );

    expect(screen.getByTestId("name-error")).toHaveTextContent("請輸入姓名");
    expect(screen.getByLabelText("姓名")).toHaveAccessibleDescription("請輸入姓名");
  });
});
