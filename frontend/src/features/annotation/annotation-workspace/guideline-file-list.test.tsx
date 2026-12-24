/** The files of the instructions, one row each (spec 04-02 §右欄 第 8、9 條). */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";

import { GuidelineColumn } from "./guideline-column";
import { OpenGuidelineFile } from "./guideline-files-context";

const LONG = `CANARY-${"很長的檔名".repeat(20)}.md`;

const FILES: GuidelineFileData[] = [
  { index: 0, fileName: "guide.pdf", mediaType: "application/pdf" },
  { index: 1, fileName: "example.png", mediaType: "image/png" },
  { index: 2, fileName: LONG, mediaType: "text/markdown" },
  { index: 3, fileName: "page.html", mediaType: "application/octet-stream" },
];

function show(files: GuidelineFileData[], onOpen = vi.fn()) {
  render(
    <OpenGuidelineFile value={onOpen}>
      <GuidelineColumn open guide={{ taskName: "CANARY-任務", instructions: "", files }} />
    </OpenGuidelineFile>,
  );
  return onOpen;
}

const rows = () => screen.getAllByTestId("ws-guideline-file-item");

describe("檔案清單", () => {
  it("[04-02-S47] 檔案列的圖示與提示: each kind has its icon, and 「預覽」 stays beside a long name", () => {
    show(FILES);

    expect(rows().map((row) => [row.dataset.kind, row.textContent])).toEqual([
      ["pdf", "guide.pdf 預覽"],
      ["image", "example.png 預覽"],
      ["markdown", `${LONG} 預覽`],
      ["other", "page.html 預覽"],
    ]);
    const icons = rows().map((row) => row.querySelector("svg")?.getAttribute("class"));
    expect(icons).toEqual([
      expect.stringMatching(/lucide-file\b(?!-)/),
      expect.stringContaining("lucide-image"),
      expect.stringContaining("lucide-file-text"),
      expect.stringMatching(/lucide-file\b(?!-)/),
    ]);
    const name = screen.getByText(LONG);
    expect(name).toHaveClass("truncate");
    expect(name).toHaveAttribute("title", LONG);
    for (const hint of screen.getAllByText("預覽")) expect(hint).toHaveClass("shrink-0");
  });

  it("is one button for each file, named by the file and what it does", async () => {
    const onOpen = show(FILES);

    await userEvent.click(screen.getByRole("button", { name: "example.png 預覽" }));

    expect(onOpen.mock.calls).toEqual([
      [FILES[1], screen.getByRole("button", { name: "example.png 預覽" })],
    ]);
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).queryByRole("link")).toBeNull();
  });
});
