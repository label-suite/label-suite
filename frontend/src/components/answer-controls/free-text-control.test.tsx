/** The free text draws the answer it is given and reports what is typed, cut at the limit. */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { FreeTextControl } from "./free-text-control";

it("draws the answer, its count and the caller's content, and reports a longer one cut", () => {
  const onChange = vi.fn<(value: string) => void>();
  render(
    <FreeTextControl
      instructions={{ input: "請閱讀", output: "請作答" }}
      content={<p>題目</p>}
      value="好"
      onChange={onChange}
      maxLength={3}
    />,
  );
  const box = screen.getByRole("textbox", { name: "請作答" });

  expect(screen.getByText("題目")).toBeInTheDocument();
  expect(box).toHaveValue("好");
  expect(screen.getByText("1 / 3")).toBeInTheDocument();
  fireEvent.change(box, { target: { value: "\u{1F600}一二三" } });

  expect(onChange).toHaveBeenCalledExactlyOnceWith("\u{1F600}一二");
  expect(box).toHaveValue("好");
});
