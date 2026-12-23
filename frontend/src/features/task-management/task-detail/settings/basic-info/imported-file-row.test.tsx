/** One imported file's row (ui-design §元件樹 ImportedFileRow; W5, W6; N10, N14). */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ImportedFileRow } from "./imported-file-row";

const FILE = { name: "complaints-2026.json", byteSize: 1_572_864 };

describe("ImportedFileRow", () => {
  it("shows the whole name in its title, the size and 已匯入, and removes by name", async () => {
    const onRemove = vi.fn();
    render(<ImportedFileRow file={FILE} onRemove={onRemove} />);

    expect(screen.getByTitle(FILE.name)).toHaveTextContent(FILE.name);
    expect(screen.getByText("1.5 MB")).toHaveTextContent("已匯入");
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "移除「complaints-2026.json」" }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("has no button at all without the right to import", () => {
    render(<ImportedFileRow file={FILE} onRemove={null} />);

    expect(screen.queryByRole("button")).toBeNull();
  });
});
