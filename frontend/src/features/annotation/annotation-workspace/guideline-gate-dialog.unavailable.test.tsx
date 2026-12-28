/** The window with instructions that cannot be formatted (spec annotation-guideline-gate). */
import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MARKDOWN, backendWith, openWorkspace } from "./guidelines.test-helper";

vi.mock("../markdown/formatted-markdown", () => ({
  get FormattedMarkdown() {
    throw new Error("the part did not arrive");
  },
}));

it("不能排版的說明可以確認: the whole text is there, and he may confirm", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const backend = backendWith(MARKDOWN);
  backend.asksToRead = true;
  backend.fileContent = () => new TextEncoder().encode("# CANARY-標題\n最後一行");
  await openWorkspace();

  const confirm = screen.getByTestId("ws-guideline-gate-confirm");
  await waitFor(() => {
    expect(confirm).not.toHaveAttribute("aria-disabled", "true");
  });
  expect(screen.getByText(/^# CANARY-標題\s最後一行$/)).toHaveClass("whitespace-pre-wrap");
});
