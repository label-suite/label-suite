/** The formatter is a part of its own, and a part may fail to arrive (spec guideline-markdown). */
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MarkdownDocument } from "./markdown-document";

vi.mock("./formatted-markdown", () => {
  throw new Error("the part did not arrive");
});

it("不能排版時仍讀得到全文: without the formatter every file is shown as text", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(
    <>
      <MarkdownDocument text={"# 甲\n第二行"} size={16} topLevel={3} />
      <MarkdownDocument text="# 乙" size={5} topLevel={3} />
    </>,
  );

  expect(await screen.findByText(/^# 甲\s第二行$/)).toHaveClass("whitespace-pre-wrap");
  expect(await screen.findByText("# 乙")).toBeVisible();
  expect(screen.queryByRole("heading")).toBeNull();
});
