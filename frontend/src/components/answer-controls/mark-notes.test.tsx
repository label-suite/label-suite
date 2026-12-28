/** The marks that are kept without being drawn (dialogue-answering ui-design §帶不進去或畫不出來的). */
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { MarkNotes } from "./mark-notes";

it("兩種數量分開寫: a line for each, in the order given, in one status", () => {
  const { rerender } = render(<MarkNotes sentences={["有 2 個重疊", "有 1 個無法定位"]} />);
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(Array.from(screen.getByRole("status").children, (line) => line.textContent)).toEqual([
    "有 2 個重疊",
    "有 1 個無法定位",
  ]);
  rerender(<MarkNotes sentences={["有 1 個無法定位"]} />);
  expect(screen.getByRole("status").textContent).toBe("有 1 個無法定位");
});

it("draws nothing without a sentence", () => {
  const { container } = render(<MarkNotes sentences={[]} />);
  expect(container).toBeEmptyDOMElement();
});
