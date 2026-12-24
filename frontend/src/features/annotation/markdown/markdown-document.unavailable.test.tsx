/** The formatter is a part of its own, and a part may fail to arrive (spec guideline-markdown). */
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MarkdownDocument } from "./markdown-document";

const network = vi.hoisted(() => ({ isDown: true }));

vi.mock("./formatted-markdown", () => ({
  get FormattedMarkdown() {
    if (network.isDown) throw new Error("the part did not arrive");
    return ({ text }: { text: string }) => <p>{`formatted ${text}`}</p>;
  },
}));

it("不能排版時仍讀得到全文: without the formatter every file is text, until it arrives", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const onShown = vi.fn();
  const { unmount } = render(
    <>
      <MarkdownDocument text={"# 甲\n第二行"} size={16} topLevel={3} onShown={onShown} />
      <MarkdownDocument text="# 乙" size={5} topLevel={3} />
    </>,
  );

  expect(onShown).not.toHaveBeenCalled();
  expect(await screen.findByText(/^# 甲\s第二行$/)).toHaveClass("whitespace-pre-wrap");
  expect(await screen.findByText("# 乙")).toBeVisible();
  expect(screen.queryByText(/^formatted/)).toBeNull();

  expect(onShown).toHaveBeenCalledTimes(1);

  unmount();
  network.isDown = false;
  render(<MarkdownDocument text="# 乙" size={5} topLevel={3} />);

  expect(await screen.findByText("formatted # 乙")).toBeVisible();
});
